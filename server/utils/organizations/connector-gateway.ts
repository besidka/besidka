import type { SQL } from 'drizzle-orm'
import type { ConnectorHeaderCredential } from '#shared/utils/connectors-auth'
import type { OrganizationConnectionOwner } from '~~/server/utils/connectors/store'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { SafeFetchGateway } from '~~/server/utils/net/safe-fetch'
import type { OrganizationConnectorRow } from '~~/server/utils/organizations/connector-store'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, eq, inArray, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { listHeaderSecrets } from '~~/server/utils/connectors/credentials'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { probeConnectorServer } from '~~/server/utils/connectors/oauth-metadata'
import { decodePublicId, encodePublicId } from '~~/server/utils/custom-db-types'
import {
  isHostBlocked,
  recordConnectorEvent,
} from '~~/server/utils/organizations/connector-store'

/**
 * The headers for a gateway in front of a server that a company hosts itself
 * (BES-829). This file is the only reader of the values, and nothing here
 * gives them to a route: `safeFetch` adds them to the requests to the origin
 * of the connector and to no other. See "A gateway in front of the server" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

type ConnectorGatewayRow
  = typeof schema.organizationConnectorGateways.$inferSelect

export interface ConnectorGateway extends SafeFetchGateway {
  /** Everything to take out of an answer or a log line. */
  secrets: string[]
}

const HTTP_UNAUTHORIZED = 401
const { organizationConnectorGateways, organizationConnectors } = schema

export function createConnectorGateway(
  origin: string,
  headers: readonly ConnectorHeaderCredential[],
): ConnectorGateway {
  return {
    origin,
    headers,
    secrets: headers.flatMap(({ value }) => listHeaderSecrets(value)),
  }
}

async function toGateway(
  row: Pick<ConnectorGatewayRow, 'origin' | 'headersEncrypted'>,
): Promise<ConnectorGateway> {
  return createConnectorGateway(
    row.origin,
    JSON.parse(await useDecryptText(row.headersEncrypted)),
  )
}

/** For a request to a listed connector. Null for a personal one. */
export async function readConnectorGateway(
  db: DbClient,
  owner: OrganizationConnectionOwner | null | undefined,
): Promise<ConnectorGateway | null> {
  if (!owner) {
    return null
  }

  const [row] = await db
    .select()
    .from(organizationConnectorGateways)
    .where(and(
      eq(
        organizationConnectorGateways.connectorId,
        owner.organizationConnectorId,
      ),
      eq(organizationConnectorGateways.organizationId, owner.organizationId),
    ))
    .limit(1)

  return row ? await toGateway(row) : null
}

/** The same for a row of the list. */
export async function readListedGateway(
  db: DbClient,
  connector: OrganizationConnectorRow,
): Promise<ConnectorGateway | null> {
  return await readConnectorGateway(db, {
    organizationId: connector.organizationId,
    organizationConnectorId: connector.id,
  })
}

/**
 * The gateways in front of these connections, by the id of the connection, for
 * the end of a sign-in. One that cannot be read is left out: the tokens cannot
 * be revoked then, but they are still deleted.
 */
export async function readConnectionGateways(
  db: DbClient,
  connectionIds: readonly string[],
): Promise<Map<string, ConnectorGateway>> {
  const gateways = new Map<string, ConnectorGateway>()

  if (connectionIds.length === 0) {
    return gateways
  }

  const ids = JSON.stringify(connectionIds.map(decodePublicId))
  const rows = await db
    .select({
      connectionId: schema.connectors.id,
      origin: organizationConnectorGateways.origin,
      headersEncrypted: organizationConnectorGateways.headersEncrypted,
    })
    .from(schema.connectors)
    .innerJoin(organizationConnectorGateways, and(
      eq(
        organizationConnectorGateways.connectorId,
        schema.connectors.organizationConnectorId,
      ),
      eq(
        organizationConnectorGateways.organizationId,
        schema.connectors.organizationId,
      ),
    ))
    .where(inArray(
      schema.connectors.id,
      sql`(select value from json_each(${ids}))`,
    ))

  for (const row of rows) {
    try {
      gateways.set(encodePublicId(row.connectionId), await toGateway(row))
    } catch {
      continue
    }
  }

  return gateways
}

/**
 * Throws unless the gateway lets a request with these headers through to the
 * server. A server that asks for a sign-in counts as reached.
 */
export async function checkConnectorGateway(
  url: string,
  headers: readonly ConnectorHeaderCredential[],
  logger: LoggerLike,
): Promise<ConnectorGateway> {
  const gateway = createConnectorGateway(new URL(url).origin, headers)
  const probe = await probeConnectorServer(url, logger, {}, gateway)

  if (probe.isGatewayRefusal) {
    throw createConnectorError('CONNECTOR_GATEWAY_REFUSED')
  }

  const isReached = (probe.status >= 200 && probe.status < 300)
    || probe.status === HTTP_UNAUTHORIZED
    || probe.challenge !== null

  if (!isReached) {
    throw createConnectorError('CONNECTOR_DISCOVERY_FAILED')
  }

  return gateway
}

function hasGateway(connectorId: number): SQL {
  return sql`exists (
    select 1 from organization_connector_gateways g
    where g.connector_id = ${connectorId}
  )`
}

/**
 * Saves the headers or puts new ones in their place. The sign-ins of the
 * members stay. False means that the connector left the list, or that its host
 * is blocked now.
 */
export async function saveConnectorGateway(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  gateway: ConnectorGateway,
): Promise<boolean> {
  const { organizationId } = change
  const headerNames = JSON.stringify(gateway.headers.map(({ name }) => name))
  const headers = await useEncryptText(JSON.stringify(gateway.headers))
  const canSave = sql`exists (
    select 1 from organization_connectors c
    where c.id = ${connector.id} and c.organization_id = ${organizationId}
  ) and not ${isHostBlocked(organizationId, connector.host)}`
  const isReplaced = hasGateway(connector.id)
  const [, , saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'gateway-saved', subject: connector.title },
      sql`${canSave} and not ${isReplaced}`,
    ),
    recordConnectorEvent(
      db,
      change,
      { action: 'gateway-replaced', subject: connector.title },
      sql`${canSave} and ${isReplaced}`,
    ),
    db.insert(organizationConnectorGateways)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`unixepoch()`.as('created_at'),
          updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
          organizationId: organizationConnectors.organizationId,
          connectorId: sql<number>`${organizationConnectors.id}`
            .as('connector_id'),
          origin: sql<string>`${gateway.origin}`.as('origin'),
          headerNames: sql<string[]>`${headerNames}`.as('header_names'),
          headersEncrypted: sql<string>`${headers}`.as('headers_encrypted'),
        })
        .from(organizationConnectors)
        .where(and(eq(organizationConnectors.id, connector.id), canSave)))
      .onConflictDoUpdate({
        target: organizationConnectorGateways.connectorId,
        set: {
          updatedAt: sql`excluded.updated_at`,
          origin: sql`excluded.origin`,
          headerNames: sql`excluded.header_names`,
          headersEncrypted: sql`excluded.headers_encrypted`,
        },
      })
      .returning({ id: organizationConnectorGateways.id }),
  ])

  return saved.length > 0
}

export async function deleteConnectorGateway(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'gateway-deleted', subject: connector.title },
      hasGateway(connector.id),
    ),
    db.delete(organizationConnectorGateways).where(and(
      eq(organizationConnectorGateways.connectorId, connector.id),
      eq(organizationConnectorGateways.organizationId, change.organizationId),
    )),
  ])
}

/**
 * The headers for a connector that left the list or whose host is blocked now,
 * once no sign-in to it is left to revoke.
 */
export async function deleteStrandedGateways(
  db: DbClient,
  organizationId?: number,
): Promise<void> {
  const {
    connectorId,
    organizationId: ownerId,
  } = organizationConnectorGateways

  await db.delete(organizationConnectorGateways).where(and(
    organizationId === undefined ? undefined : eq(ownerId, organizationId),
    sql`not exists (
      select 1 from organization_connectors c
      where c.id = ${connectorId}
        and c.organization_id = ${ownerId}
        and not exists (
          select 1 from organization_blocked_hosts b
          where b.organization_id = c.organization_id
            and (
              b.host = c.host
              or substr(c.host, -length(b.host) - 1) = '.' || b.host
            )
        )
    )`,
    sql`not exists (
      select 1 from connectors m
      where m.organization_id = ${ownerId}
        and m.organization_connector_id = ${connectorId}
    )`,
  ))
}
