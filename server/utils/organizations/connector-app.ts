import type { SQL } from 'drizzle-orm'
import type { ConnectorOAuthDiscovery } from '~~/server/utils/connectors/oauth-metadata'
import type {
  ConnectorClientRegistration,
  OrganizationConnectionOwner,
} from '~~/server/utils/connectors/store'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ConnectorAppMetadata } from '~~/server/utils/organizations/connector-app-discovery'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  findAppRevocationEndpoint,
} from '~~/server/utils/organizations/connector-app-discovery'
import {
  isHostBlocked,
  recordConnectorEvent,
} from '~~/server/utils/organizations/connector-store'

/**
 * The app that an organization registered at the service of a connector
 * (BES-827). This file is the only reader of the secret, and nothing here
 * gives it to a route: it goes only into the requests to the token address
 * that was saved with it. See "The organization's own app" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

type ConnectorAppRow = typeof schema.organizationConnectorApps.$inferSelect

const { organizationConnectorApps, organizationConnectors } = schema

function hasApp(connectorId: number): SQL {
  return sql`exists (
    select 1 from organization_connector_apps a
    where a.connector_id = ${connectorId}
  )`
}

/**
 * Saves the app or puts a new one in its place. False means that the
 * connector left the list, that its host is blocked now, or that everybody
 * uses one key.
 */
export async function saveConnectorApp(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  app: ConnectorAppMetadata & {
    clientId: string
    clientSecret: string
    scopes: string | null
  },
): Promise<boolean> {
  const { organizationId } = change
  const clientSecret = await useEncryptText(app.clientSecret)
  const canSave = sql`exists (
    select 1 from organization_connectors c
    where c.id = ${connector.id} and c.organization_id = ${organizationId}
  ) and not exists (
    select 1 from organization_connector_accounts k
    where k.connector_id = ${connector.id}
  ) and not ${isHostBlocked(organizationId, connector.host)}`
  const isReplaced = hasApp(connector.id)
  const [, , saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'app-saved', subject: connector.title },
      sql`${canSave} and not ${isReplaced}`,
    ),
    recordConnectorEvent(
      db,
      change,
      { action: 'app-replaced', subject: connector.title },
      sql`${canSave} and ${isReplaced}`,
    ),
    db.insert(organizationConnectorApps)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`unixepoch()`.as('created_at'),
          updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
          organizationId: organizationConnectors.organizationId,
          connectorId: sql<number>`${organizationConnectors.id}`
            .as('connector_id'),
          clientId: sql<string>`${app.clientId}`.as('client_id'),
          clientSecretEncrypted: sql<string>`${clientSecret}`
            .as('client_secret_encrypted'),
          issuer: sql<string>`${app.issuer}`.as('issuer'),
          tokenEndpoint: sql<string>`${app.tokenEndpoint}`
            .as('token_endpoint'),
          tokenEndpointAuthMethod: sql<
            ConnectorAppRow['tokenEndpointAuthMethod']
          >`${app.tokenEndpointAuthMethod}`.as('token_endpoint_auth_method'),
          scopes: sql<string | null>`${app.scopes}`.as('scopes'),
          revision: sql<string>`${crypto.randomUUID()}`.as('revision'),
          rejectedAt: sql<Date | null>`null`.as('rejected_at'),
        })
        .from(organizationConnectors)
        .where(and(eq(organizationConnectors.id, connector.id), canSave)))
      .onConflictDoUpdate({
        target: organizationConnectorApps.connectorId,
        set: {
          updatedAt: sql`excluded.updated_at`,
          clientId: sql`excluded.client_id`,
          clientSecretEncrypted: sql`excluded.client_secret_encrypted`,
          issuer: sql`excluded.issuer`,
          tokenEndpoint: sql`excluded.token_endpoint`,
          tokenEndpointAuthMethod: sql`excluded.token_endpoint_auth_method`,
          scopes: sql`excluded.scopes`,
          revision: sql`excluded.revision`,
          rejectedAt: null,
        },
      })
      .returning({ id: organizationConnectorApps.id }),
  ])

  return saved.length > 0
}

/**
 * The statements that delete the app, for a batch in this order. With a
 * `condition` both count only while it is true.
 */
export function buildAppDeletion(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  condition?: SQL,
) {
  return [
    recordConnectorEvent(
      db,
      change,
      { action: 'app-deleted', subject: connector.title },
      and(hasApp(connector.id), condition),
    ),
    db.delete(organizationConnectorApps).where(and(
      eq(organizationConnectorApps.connectorId, connector.id),
      eq(organizationConnectorApps.organizationId, change.organizationId),
      condition,
    )),
  ] as const
}

export async function deleteConnectorApp(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
): Promise<void> {
  await db.batch(buildAppDeletion(db, change, connector))
}

async function readApp(
  db: DbClient,
  owner: OrganizationConnectionOwner,
): Promise<ConnectorAppRow | null> {
  const [row] = await db
    .select()
    .from(organizationConnectorApps)
    .where(and(
      eq(organizationConnectorApps.connectorId, owner.organizationConnectorId),
      eq(organizationConnectorApps.organizationId, owner.organizationId),
    ))
    .limit(1)

  return row ?? null
}

export interface OrganizationAppClient {
  registration: ConnectorClientRegistration
  /** What the sign-in asks for. Null asks for nothing. */
  scope: string | null
}

/**
 * How a member signs in when the organization has an app, or null when it has
 * none. The registration has no secret. It throws when the service names
 * another sign-in server or token address than on the day the app was saved,
 * because the secret must never go there.
 */
export async function resolveOrganizationAppClient(
  db: DbClient,
  owner: OrganizationConnectionOwner,
  oauth: ConnectorOAuthDiscovery,
  redirectUri: string,
): Promise<OrganizationAppClient | null> {
  const app = await readApp(db, owner)

  if (!app) {
    return null
  }

  if (
    app.issuer !== oauth.issuer
    || app.tokenEndpoint !== oauth.metadata.tokenEndpoint
  ) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_OUTDATED')
  }

  return {
    registration: {
      clientId: app.clientId,
      registrationKind: 'organization',
      tokenEndpointAuthMethod: app.tokenEndpointAuthMethod,
      redirectUri,
      tokenEndpoint: app.tokenEndpoint,
      revocationEndpoint: oauth.metadata.revocationEndpoint
        ?? findAppRevocationEndpoint(app.issuer),
      resource: oauth.resource,
      organizationAppRevision: app.revision,
    },
    scope: app.scopes,
  }
}

/**
 * The registration for one request to the token address, with the secret of
 * the app when it is one of an organization. Null when that app was replaced
 * or deleted. Never store or return the result.
 */
export async function withAppSecret(
  db: DbClient,
  owner: OrganizationConnectionOwner | null,
  registration: ConnectorClientRegistration,
): Promise<ConnectorClientRegistration | null> {
  if (registration.registrationKind !== 'organization') {
    return registration
  }

  const app = owner ? await readApp(db, owner) : null

  if (
    !app
    || app.revision !== registration.organizationAppRevision
    || app.tokenEndpoint !== registration.tokenEndpoint
  ) {
    return null
  }

  return {
    ...registration,
    clientId: app.clientId,
    clientSecret: await useDecryptText(app.clientSecretEncrypted),
  }
}

/**
 * Remembers whether the service accepts the app, so the owners and admins see
 * a secret that stopped working. Only for the app that was used, and never for
 * another kind of client.
 */
export async function settleConnectorApp(
  db: DbClient,
  registration: ConnectorClientRegistration,
  isAccepted: boolean,
  logger?: LoggerLike,
): Promise<void> {
  const { rejectedAt, revision } = organizationConnectorApps

  if (!registration.organizationAppRevision) {
    return
  }

  try {
    await db
      .update(organizationConnectorApps)
      .set({
        rejectedAt: isAccepted ? null : new Date(),
        updatedAt: sql`${organizationConnectorApps.updatedAt}`,
      })
      .where(and(
        eq(revision, registration.organizationAppRevision),
        isAccepted ? isNotNull(rejectedAt) : isNull(rejectedAt),
      ))
  } catch (exception) {
    logger?.set({
      attributes: { connectors: { appState: exceptionSummary(exception) } },
    })
  }
}
