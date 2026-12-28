import type { ConnectorHeaderCredential } from '#shared/utils/connectors-auth'
import type { SQL } from 'drizzle-orm'
import type {
  ConnectorCredentials,
  ConnectorRecord,
} from '~~/server/utils/connectors/store'
import type { ConnectorToolDefinition } from '~~/server/utils/connectors/tool-definitions'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, eq, isNotNull, isNull, notInArray, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  organizationOf,
  readConnectorCredentials,
  updateConnector,
} from '~~/server/utils/connectors/store'
import {
  isConnectorToolDefaultAllowed,
} from '~~/server/utils/connectors/tool-definitions'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { buildAppDeletion } from '~~/server/utils/organizations/connector-app'
import {
  isHostBlocked,
  recordConnectorEvent,
} from '~~/server/utils/organizations/connector-store'

/**
 * The one key that everybody in an organization uses for a connector
 * (BES-822). This file is the only reader of the key, and nothing here gives
 * it to a route: it goes only into the requests to the service. See "One
 * account for everyone" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizationConnectorAccounts,
  organizationConnectorTools,
  organizationConnectors,
} = schema

function hasAccount(connectorId: number): SQL {
  return sql`exists (
    select 1 from organization_connector_accounts a
    where a.connector_id = ${connectorId}
  )`
}

/**
 * Saves the key or puts a new one in its place. False means that the
 * connector left the list, or that its host is blocked now.
 *
 * With the first key every call runs under one name, so a tool that an owner
 * or admin allowed before asks again, unless it only reads. `definitions` are
 * the tools that the service lists for this key. Nobody signs in any more, so
 * the app of the organization goes too (BES-827).
 */
export async function saveConnectorAccount(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  account: {
    credential: ConnectorHeaderCredential
    consentVersion: string
    definitions: readonly ConnectorToolDefinition[]
  },
): Promise<boolean> {
  const { organizationId } = change
  const headerValue = await useEncryptText(account.credential.value)
  const readTools = JSON.stringify(account.definitions
    .filter(isConnectorToolDefaultAllowed)
    .map(({ name }) => name))
  const canSave = sql`exists (
    select 1 from organization_connectors c
    where c.id = ${connector.id} and c.organization_id = ${organizationId}
  ) and not ${isHostBlocked(organizationId, connector.host)}`
  const isShared = hasAccount(connector.id)
  const [, , , saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'account-saved', subject: connector.title },
      sql`${canSave} and not ${isShared}`,
    ),
    recordConnectorEvent(
      db,
      change,
      { action: 'account-replaced', subject: connector.title },
      sql`${canSave} and ${isShared}`,
    ),
    db
      .update(organizationConnectorTools)
      .set({ rule: 'ask' })
      .where(and(
        eq(organizationConnectorTools.connectorId, connector.id),
        eq(organizationConnectorTools.rule, 'allow'),
        notInArray(
          organizationConnectorTools.toolName,
          sql`(select value from json_each(${readTools}))`,
        ),
        sql`${canSave} and not ${isShared}`,
      )),
    db.insert(organizationConnectorAccounts)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`unixepoch()`.as('created_at'),
          updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
          organizationId: organizationConnectors.organizationId,
          connectorId: sql<number>`${organizationConnectors.id}`
            .as('connector_id'),
          headerName: sql<string>`${account.credential.name}`
            .as('header_name'),
          headerValueEncrypted: sql<string>`${headerValue}`
            .as('header_value_encrypted'),
          consentVersion: sql<string>`${account.consentVersion}`
            .as('consent_version'),
          consentedAt: sql<Date>`unixepoch()`.as('consented_at'),
          rejectedAt: sql<Date | null>`null`.as('rejected_at'),
        })
        .from(organizationConnectors)
        .where(and(eq(organizationConnectors.id, connector.id), canSave)))
      .onConflictDoUpdate({
        target: organizationConnectorAccounts.connectorId,
        set: {
          updatedAt: sql`excluded.updated_at`,
          headerName: sql`excluded.header_name`,
          headerValueEncrypted: sql`excluded.header_value_encrypted`,
          consentVersion: sql`excluded.consent_version`,
          consentedAt: sql`excluded.consented_at`,
          rejectedAt: null,
        },
      })
      .returning({ id: organizationConnectorAccounts.id }),
    ...buildAppDeletion(db, change, connector, canSave),
  ])

  return saved.length > 0
}

/** Members sign in themselves again. */
export async function deleteConnectorAccount(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'account-deleted', subject: connector.title },
      hasAccount(connector.id),
    ),
    db.delete(organizationConnectorAccounts)
      .where(eq(organizationConnectorAccounts.connectorId, connector.id)),
  ])
}

async function readAccount(
  db: DbClient,
  owner: { organizationId: number, organizationConnectorId: number },
) {
  const [row] = await db
    .select()
    .from(organizationConnectorAccounts)
    .where(and(
      eq(
        organizationConnectorAccounts.connectorId,
        owner.organizationConnectorId,
      ),
      eq(organizationConnectorAccounts.organizationId, owner.organizationId),
    ))
    .limit(1)

  return row ?? null
}

export interface SavedAccount {
  header: ConnectorHeaderCredential
  /** Names this key, see `settleAccount`. */
  generation: string
}

/** For the tools that an owner or admin reviews. Never return it to them. */
export async function readSavedAccount(
  db: DbClient,
  connector: OrganizationConnectorRow,
): Promise<SavedAccount | null> {
  const account = await readAccount(db, {
    organizationId: connector.organizationId,
    organizationConnectorId: connector.id,
  })

  return account
    ? {
      header: {
        name: account.headerName,
        value: await useDecryptText(account.headerValueEncrypted),
      },
      generation: account.headerValueEncrypted,
    }
    : null
}

/**
 * What a request to the service of a connection carries: the credentials of
 * the person, or the key of the organization for a shared connection. Only
 * for code that contacts the service. Everything that shows, ends or revokes
 * a sign-in reads `readConnectorCredentials`, which never has this key.
 */
export async function readRequestCredentials(
  db: DbClient,
  userId: number,
  connector: ConnectorRecord,
): Promise<ConnectorCredentials | null> {
  if (connector.authType !== 'shared') {
    return await readConnectorCredentials(db, userId, connector.id)
  }

  const organization = organizationOf(connector)
  const account = organization ? await readAccount(db, organization) : null

  if (!account) {
    return null
  }

  return {
    connectorId: connector.id,
    issuer: '',
    clientRegistration: null,
    accessToken: null,
    refreshToken: null,
    headerName: account.headerName,
    headerValue: await useDecryptText(account.headerValueEncrypted),
    scope: null,
    expiresAt: null,
    updatedAt: account.updatedAt,
    generation: account.headerValueEncrypted,
  }
}

/**
 * Remembers whether the service accepts the key, so the owners and admins see
 * a key that stopped working. Only for the key that was used: the
 * `generation` of an older one changes nothing.
 */
export async function settleAccount(
  db: DbClient,
  account: { connectorId: number, generation: string },
  isAccepted: boolean,
  logger: LoggerLike,
): Promise<void> {
  const { rejectedAt } = organizationConnectorAccounts

  try {
    await db
      .update(organizationConnectorAccounts)
      .set({
        rejectedAt: isAccepted ? null : new Date(),
        updatedAt: sql`${organizationConnectorAccounts.updatedAt}`,
      })
      .where(and(
        eq(organizationConnectorAccounts.connectorId, account.connectorId),
        eq(
          organizationConnectorAccounts.headerValueEncrypted,
          account.generation,
        ),
        isAccepted ? isNotNull(rejectedAt) : isNull(rejectedAt),
      ))
  } catch (exception) {
    logger.set({
      attributes: {
        connectors: { accountState: exceptionSummary(exception) },
      },
    })
  }
}

/**
 * The same after a request of a member. It does nothing for a sign-in of
 * their own. A key that works takes the old error off their connection.
 */
export async function settleSharedConnection(
  db: DbClient,
  connector: ConnectorRecord,
  credentials: ConnectorCredentials | null,
  isAccepted: boolean,
  logger: LoggerLike,
): Promise<void> {
  if (
    connector.authType !== 'shared'
    || connector.organizationConnectorId === null
    || !credentials
  ) {
    return
  }

  await settleAccount(db, {
    connectorId: connector.organizationConnectorId,
    generation: credentials.generation,
  }, isAccepted, logger)

  if (isAccepted && connector.lastError) {
    await updateConnector(db, connector.userId, connector.id, {
      lastError: null,
    })
  }
}
