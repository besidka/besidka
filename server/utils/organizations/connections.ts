import type { SQL } from 'drizzle-orm'
import type {
  ConnectorCredentials,
  OrganizationConnectionOwner,
} from '~~/server/utils/connectors/store'
import type { ResolvedConnectorTarget } from '~~/server/utils/connectors/add'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import { and, asc, eq, exists, inArray, isNotNull, sql } from 'drizzle-orm'
import {
  CONNECTOR_REVOKE_DEADLINE_MS,
} from '#shared/utils/connectors-policy'
import { findConnectorAppService } from '~~/config/connector-apps'
import { findConnectorPreset } from '~~/config/connectors-catalog'
import * as schema from '~~/server/db/schema'
import { resolveConnectorTarget } from '~~/server/utils/connectors/add'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { deleteConnectorIconCache } from '~~/server/utils/connectors/icon'
import { revokeCredentialsBatch } from '~~/server/utils/connectors/revoke'
import {
  hasOrganizationConnection,
  isStrandedConnection,
  readConnectorCredentials,
} from '~~/server/utils/connectors/store'
import { deleteCatalogSnapshot } from '~~/server/utils/connectors/tool-cache'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  canSignInToListed,
  loadOrganizationConnectorRules,
} from '~~/server/utils/organizations/connector-rules'
import {
  deleteStrandedGateways,
} from '~~/server/utils/organizations/connector-gateway'
import {
  findOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'

/**
 * The sign-ins of members to the connectors of their organization (BES-820).
 * A row of `connectors` with an `organizationId` belongs to one person in one
 * organization. See "Connectors" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const END_BATCH = 25

/**
 * Throws unless this person may sign in to this connector right now. Asked
 * when the sign-in starts and again when it comes back. `isShared` is for a
 * connection that uses the key of the organization instead. For a connection
 * that exists, `appRevision` is the app it was made with: after another one is
 * saved, it cannot sign in again and a new one takes its place.
 */
export async function assertOrganizationSignIn(
  db: DbClient,
  userId: number,
  owner: OrganizationConnectionOwner,
  { isShared = false, appRevision }: {
    isShared?: boolean
    appRevision?: string | null
  } = {},
): Promise<{ hasApp: boolean }> {
  const rules = await loadOrganizationConnectorRules(db, {
    organizationId: owner.organizationId,
    userId,
    addressHashes: [],
  })
  const listed = rules.listed.find(({ id }) => {
    return id === owner.organizationConnectorId
  })

  if (!listed || !canSignInToListed(rules, listed)) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_REFUSED')
  }

  if (listed.isShared !== isShared) {
    throw createConnectorError(listed.isShared
      ? 'CONNECTOR_ORGANIZATION_ACCOUNT'
      : 'CONNECTOR_ORGANIZATION_REFUSED')
  }

  if (
    !isShared
    && appRevision !== undefined
    && appRevision !== listed.appRevision
  ) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_CHANGED')
  }

  return { hasApp: listed.appRevision !== null }
}

/** The same, for a first sign-in. */
export async function assertNewOrganizationSignIn(
  db: DbClient,
  userId: number,
  owner: OrganizationConnectionOwner,
): Promise<{ hasApp: boolean }> {
  const access = await assertOrganizationSignIn(db, userId, owner)

  if (await hasOrganizationConnection(db, userId, owner)) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_SIGNED_IN')
  }

  return access
}

/**
 * The address that an owner or admin saved, for the sign-in of a member. It
 * stays on the server, because it can hold a secret: the member sees only the
 * host. The preset gives the name of the tools and the kinds of sign-in, never
 * another address than the one on the list. With an app of the organization
 * there is one kind of sign-in, whatever the preset says. A service that takes
 * nothing but such an app is refused here, before the consent.
 */
export async function resolveOrganizationTarget(
  db: DbClient,
  userId: number,
  owner: OrganizationConnectionOwner,
): Promise<ResolvedConnectorTarget> {
  const { hasApp } = await assertNewOrganizationSignIn(db, userId, owner)

  const listed = await findOrganizationConnector(
    db,
    owner.organizationId,
    owner.organizationConnectorId,
  )

  if (!listed) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_REFUSED')
  }

  const target = await toOrganizationTarget(listed)

  if (!hasApp && findConnectorAppService(target.host)?.isAppRequired) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_NEEDED')
  }

  return hasApp
    ? {
      ...target,
      allowOAuth: true,
      headerNames: [],
      usesOrganizationApp: true,
    }
    : target
}

export async function toOrganizationTarget(
  listed: OrganizationConnectorRow,
): Promise<ResolvedConnectorTarget> {
  const url = await useDecryptText(listed.urlEncrypted)
  const preset = listed.presetId
    ? findConnectorPreset(listed.presetId)
    : undefined
  const target = resolveConnectorTarget({
    url,
    title: listed.title,
    presetId: preset?.id,
    source: { via: 'app' },
  })

  return {
    ...target,
    url,
    host: new URL(url).host,
    title: listed.title,
    organization: {
      organizationId: listed.organizationId,
      organizationConnectorId: listed.id,
    },
  }
}

export interface EndedConnectionsScope {
  organizationId?: number
  userId?: number
  /** Only those that nobody may use any more, see `isStrandedConnection`. */
  isStrandedOnly?: boolean
}

/**
 * Ends sign-ins for good: asks the services to revoke the tokens, then
 * deletes the connections with their tokens, consents and settings. The calls
 * stopped before this, because the gate reads the rules for every call.
 *
 * It never throws and spends at most 10 seconds on the services. What is left
 * after that, the hourly `organization-data-sweep` ends. The headers for a
 * gateway go last, because the revocation needs them.
 */
export async function endOrganizationConnections(
  db: DbClient,
  scope: EndedConnectionsScope,
  logger: LoggerLike,
): Promise<void> {
  const kv = useKV()
  const deadline = new AbortController()
  const timer = setTimeout(() => {
    deadline.abort()
  }, CONNECTOR_REVOKE_DEADLINE_MS)
  const hosts = new Set<string>()
  const { connectors } = schema
  let ended = 0
  let revoked = 0
  let error: ReturnType<typeof exceptionSummary> | undefined

  try {
    let hasMore = true

    while (hasMore && !deadline.signal.aborted) {
      const rows = await db
        .select({
          id: connectors.id,
          userId: connectors.userId,
          origin: connectors.origin,
        })
        .from(connectors)
        .where(isInScope(scope))
        .orderBy(asc(connectors.id))
        .limit(END_BATCH)
      const credentials: ConnectorCredentials[] = []

      for (const row of rows) {
        const stored = await readStoredCredentials(db, row, logger)

        if (stored) {
          credentials.push(stored)
        }
      }

      revoked += (await revokeCredentialsBatch(db, credentials, {
        signal: deadline.signal,
      })).revoked

      await deleteConnectionRows(db, rows.map(({ id }) => id))
      ended += rows.length
      hasMore = rows.length === END_BATCH

      for (const { id, origin } of rows) {
        hosts.add(new URL(origin).host)
        await deleteConnectorIconCache(kv, encodePublicId(id))
        await deleteCatalogSnapshot(kv, encodePublicId(id))
      }
    }

    await deleteStrandedGateways(db, scope.organizationId)
  } catch (exception) {
    error = exceptionSummary(exception)
  } finally {
    clearTimeout(timer)
  }

  if (ended === 0 && !error) {
    return
  }

  logger.set({
    attributes: {
      organizationConnections: {
        ended,
        tokensRevoked: revoked,
        timedOut: deadline.signal.aborted,
        ...(error ? { error } : {}),
      },
      ...(ended > 0
        ? {
          legalConsent: {
            action: 'connector-withdrawn',
            reason: 'organization-access-ended',
            hosts: [...hosts],
          },
        }
        : {}),
    },
  })
}

function isInScope(scope: EndedConnectionsScope): SQL | undefined {
  const { connectors } = schema

  return and(
    scope.organizationId === undefined
      ? isNotNull(connectors.organizationId)
      : eq(connectors.organizationId, scope.organizationId),
    scope.userId === undefined
      ? undefined
      : eq(connectors.userId, scope.userId),
    scope.isStrandedOnly ? isStrandedConnection() : undefined,
  )
}

/** Tokens that cannot be read cannot be revoked, but must still go. */
async function readStoredCredentials(
  db: DbClient,
  row: { id: number, userId: number },
  logger: LoggerLike,
): Promise<ConnectorCredentials | null> {
  try {
    return await readConnectorCredentials(
      db,
      row.userId,
      encodePublicId(row.id),
    )
  } catch (exception) {
    logger.set({
      attributes: {
        organizationConnections: { unreadable: exceptionSummary(exception) },
      },
    })

    return null
  }
}

/**
 * Keeps the choice of a member who had turned the connector off, for the case
 * that everybody uses one account later. Nothing stays for a person who left
 * or a connector that is gone.
 */
function rememberOptOuts(db: DbClient, ids: readonly number[]) {
  const {
    connectors,
    organizationConnectorOptOuts: optOuts,
    organizationConnectors: listed,
    organizationMembers: members,
  } = schema

  return [
    db.delete(optOuts).where(exists(db
      .select({ id: connectors.id })
      .from(connectors)
      .where(and(
        inArray(connectors.id, [...ids]),
        eq(connectors.organizationConnectorId, optOuts.connectorId),
        eq(connectors.userId, optOuts.userId),
      )))),
    db.insert(optOuts).select(db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: sql<Date>`unixepoch()`.as('created_at'),
        organizationId: listed.organizationId,
        connectorId: listed.id,
        userId: connectors.userId,
      })
      .from(connectors)
      .innerJoin(listed, and(
        eq(listed.id, connectors.organizationConnectorId),
        eq(listed.organizationId, connectors.organizationId),
      ))
      .innerJoin(members, and(
        eq(members.organizationId, connectors.organizationId),
        eq(members.userId, connectors.userId),
      ))
      .where(and(
        inArray(connectors.id, [...ids]),
        eq(connectors.enabled, false),
      )))
      .onConflictDoNothing(),
  ] as const
}

async function deleteConnectionRows(
  db: DbClient,
  ids: readonly number[],
): Promise<void> {
  if (ids.length === 0) {
    return
  }

  const publicIds = ids.map(encodePublicId)
  const {
    connectorChatSettings,
    connectorCredentials,
    connectorToolSettings,
    connectors,
  } = schema

  await db.batch([
    ...rememberOptOuts(db, ids),
    db.delete(connectorCredentials)
      .where(inArray(connectorCredentials.connectorId, publicIds)),
    db.delete(connectorToolSettings)
      .where(inArray(connectorToolSettings.connectorId, publicIds)),
    db.delete(connectorChatSettings)
      .where(inArray(connectorChatSettings.connectorId, publicIds)),
    db.delete(connectors).where(inArray(connectors.id, [...ids])),
  ])
}
