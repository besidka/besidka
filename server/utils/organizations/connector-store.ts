import type {
  OrganizationConnectorEventItem,
  OrganizationConnectorPersonItem,
  OrganizationConnectorsPayload,
} from '#shared/types/organization-connectors.d'
import type {
  OrganizationConnectorAccess,
  OrganizationConnectorAction,
  OrganizationConnectorRule,
  OrganizationToolRule,
} from '#shared/utils/organization-connectors'
import type { SQL } from 'drizzle-orm'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gte,
  inArray,
  ne,
  notExists,
  notInArray,
  sql,
} from 'drizzle-orm'
import {
  DEFAULT_ORGANIZATION_CONNECTOR_RULE,
  MAX_ORGANIZATION_BLOCKED_HOSTS,
  MAX_ORGANIZATION_CONNECTORS,
  MAX_ORGANIZATION_CONNECTOR_PEOPLE,
  MAX_ORGANIZATION_CONNECTOR_TOOLS,
  ORGANIZATION_CONNECTOR_CALLS_DAYS,
  ORGANIZATION_CONNECTOR_EVENTS_LIMIT,
  isHostUnder,
} from '#shared/utils/organization-connectors'
import * as schema from '~~/server/db/schema'
import {
  hashConnectorAddress,
  readAddressHost,
} from '~~/server/utils/organizations/connector-address'

/**
 * Saves and lists the connectors of an organization (BES-817).
 * `server/utils/organizations/connector-rules.ts` reads them for every
 * message and call. Every change goes into one batch with its record. The
 * record goes first, with the condition of the change, so there is no record
 * of a change that did not happen.
 */

type DbClient = ReturnType<typeof useDb>

export type OrganizationConnectorRow
  = typeof schema.organizationConnectors.$inferSelect

export interface ReviewedToolInput {
  name: string
  definitionHash: string
  rule: OrganizationToolRule
}

const DAY_MS = 24 * 60 * 60 * 1000
const RECENT_CALLS_MS = ORGANIZATION_CONNECTOR_CALLS_DAYS * DAY_MS

const {
  connectorToolCalls,
  organizationBlockedHosts,
  organizationConnectorEvents,
  organizationConnectorPeople,
  organizationConnectorTools,
  organizationConnectors,
  organizationMembers,
  organizations,
  users,
} = schema

const ORGANIZATION_TABLES = [
  organizationConnectors,
  organizationConnectorPeople,
  organizationConnectorTools,
  organizationBlockedHosts,
  organizationConnectorEvents,
] as const

interface ConnectorEvent {
  action: OrganizationConnectorAction
  subject?: string
  toolName?: string | null
  amount?: number | null
  memberUserId?: number
}

/** The batch has the change after it, with the same condition. */
function recordConnectorEvent(
  db: DbClient,
  change: OrganizationPolicyChange,
  event: ConnectorEvent,
  condition: SQL | undefined,
) {
  return db.insert(organizationConnectorEvents).select(db
    .select({
      id: sql<number>`null`.as('id'),
      createdAt: sql<Date>`unixepoch()`.as('created_at'),
      organizationId: organizations.id,
      actorUserId: sql<number>`${change.actorUserId}`.as('actor_user_id'),
      action: sql<OrganizationConnectorAction>`${event.action}`.as('action'),
      subject: sql<string | null>`${event.subject ?? null}`.as('subject'),
      toolName: sql<string | null>`${event.toolName ?? null}`
        .as('tool_name'),
      amount: sql<number | null>`${event.amount ?? null}`.as('amount'),
      memberUserId: sql<number | null>`${event.memberUserId ?? null}`
        .as('member_user_id'),
    })
    .from(organizations)
    .where(and(eq(organizations.id, change.organizationId), condition)))
}

export async function readOrganizationConnectors(
  db: DbClient,
  organizationId: number,
): Promise<Omit<OrganizationConnectorsPayload, 'areConnectorsOff'>> {
  const [
    organizationRows,
    connectors,
    blocked,
    people,
    tools,
    members,
    calls,
  ] = await db
    .batch([
      db
        .select({ rule: organizations.connectorRule })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1),
      db
        .select()
        .from(organizationConnectors)
        .where(eq(organizationConnectors.organizationId, organizationId))
        .orderBy(asc(organizationConnectors.title)),
      db
        .select()
        .from(organizationBlockedHosts)
        .where(eq(organizationBlockedHosts.organizationId, organizationId))
        .orderBy(asc(organizationBlockedHosts.host)),
      db
        .select({
          connectorId: organizationConnectorPeople.connectorId,
          total: count().as('total'),
        })
        .from(organizationConnectorPeople)
        .where(eq(organizationConnectorPeople.organizationId, organizationId))
        .groupBy(organizationConnectorPeople.connectorId),
      db
        .select({
          connectorId: organizationConnectorTools.connectorId,
          rule: organizationConnectorTools.rule,
          total: count().as('total'),
        })
        .from(organizationConnectorTools)
        .where(eq(organizationConnectorTools.organizationId, organizationId))
        .groupBy(
          organizationConnectorTools.connectorId,
          organizationConnectorTools.rule,
        ),
      db
        .select({
          connectorId: schema.connectors.organizationConnectorId,
          total: count().as('total'),
        })
        .from(schema.connectors)
        .where(and(
          eq(schema.connectors.organizationId, organizationId),
          ne(schema.connectors.status, 'needs-auth'),
        ))
        .groupBy(schema.connectors.organizationConnectorId),
      db
        .select({
          connectorId: connectorToolCalls.organizationConnectorId,
          total: count().as('total'),
        })
        .from(connectorToolCalls)
        .where(and(
          inArray(
            connectorToolCalls.organizationConnectorId,
            db
              .select({ id: organizationConnectors.id })
              .from(organizationConnectors)
              .where(eq(organizationConnectors.organizationId, organizationId)),
          ),
          gte(
            connectorToolCalls.createdAt,
            new Date(Date.now() - RECENT_CALLS_MS),
          ),
          notInArray(connectorToolCalls.outcome, ['denied', 'pending']),
        ))
        .groupBy(connectorToolCalls.organizationConnectorId),
    ])
  const totalOf = (
    totals: readonly { connectorId: number | null, total: number }[],
    connectorId: number,
  ) => {
    return totals.find((row) => {
      return row.connectorId === connectorId
    })?.total ?? 0
  }

  return {
    rule: organizationRows[0]?.rule ?? DEFAULT_ORGANIZATION_CONNECTOR_RULE,
    connectors: connectors.map((row) => {
      const countTools = (rule: OrganizationToolRule) => {
        return tools.find((tool) => {
          return tool.connectorId === row.id && tool.rule === rule
        })?.total ?? 0
      }

      return {
        id: String(row.id),
        title: row.title,
        host: row.host,
        presetId: row.presetId,
        isEnabled: row.enabled,
        isBlocked: blocked.some(({ host }) => isHostUnder(row.host, host)),
        access: row.access,
        people: totalOf(people, row.id),
        connectedMembers: totalOf(members, row.id),
        recentCalls: totalOf(calls, row.id),
        tools: {
          allow: countTools('allow'),
          ask: countTools('ask'),
          off: countTools('off'),
        },
        hasNewTools: row.unreviewedSeenAt !== null,
      }
    }),
    blockedHosts: blocked.map(({ id, host }) => ({ id: String(id), host })),
  }
}

export async function findOrganizationConnector(
  db: DbClient,
  organizationId: number,
  connectorId: number,
): Promise<OrganizationConnectorRow | null> {
  const [row] = await db
    .select()
    .from(organizationConnectors)
    .where(isConnectorOf(organizationId, connectorId))
    .limit(1)

  return row ?? null
}

export async function setOrganizationConnectorRule(
  db: DbClient,
  change: OrganizationPolicyChange,
  rule: OrganizationConnectorRule,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: rule === 'open' ? 'rule-open' : 'rule-listed' },
      sql`coalesce(
        ${organizations.connectorRule},
        ${DEFAULT_ORGANIZATION_CONNECTOR_RULE}
      ) <> ${rule}`,
    ),
    db
      .update(organizations)
      .set({ connectorRule: rule })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

export type AddConnectorResult
  = 'added' | 'listed' | 'blocked' | 'full'

/**
 * Puts an address on the list. All of its tools are off until somebody
 * reviews them. The limit and the blocked hosts are part of the statement.
 */
export async function addOrganizationConnector(
  db: DbClient,
  change: OrganizationPolicyChange,
  target: { url: string, title: string, presetId: string | null },
): Promise<AddConnectorResult> {
  const { organizationId } = change
  const host = readAddressHost(target.url)
  const addressHash = await hashConnectorAddress(organizationId, target.url)
  const urlEncrypted = await useEncryptText(target.url)
  const isListed = sql`exists (
    select 1 from organization_connectors c
    where c.organization_id = ${organizationId}
      and c.address_hash = ${addressHash}
  )`
  const isBlocked = sql`exists (
    select 1 from organization_blocked_hosts b
    where b.organization_id = ${organizationId}
      and (
        b.host = ${host}
        or substr(${host}, -length(b.host) - 1) = '.' || b.host
      )
  )`
  const isFull = sql`(
    select count(*) from organization_connectors c
    where c.organization_id = ${organizationId}
  ) >= ${MAX_ORGANIZATION_CONNECTORS}`
  const canAdd = sql`
    not ${isListed} and not ${isBlocked} and not (${isFull})
  `
  const [, added, states] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'connector-added', subject: target.title },
      canAdd,
    ),
    db.insert(organizationConnectors).select(db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: sql<Date>`unixepoch()`.as('created_at'),
        updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
        organizationId: organizations.id,
        title: sql<string>`${target.title}`.as('title'),
        host: sql<string>`${host}`.as('host'),
        urlEncrypted: sql<string>`${urlEncrypted}`.as('url_encrypted'),
        addressHash: sql<string>`${addressHash}`.as('address_hash'),
        presetId: sql<string | null>`${target.presetId}`.as('preset_id'),
        enabled: sql<boolean>`1`.as('enabled'),
        access: sql<OrganizationConnectorAccess>`'everyone'`.as('access'),
        unreviewedSeenAt: sql<Date | null>`null`.as('unreviewed_seen_at'),
      })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), canAdd)))
      .returning({ id: organizationConnectors.id }),
    db
      .select({
        isBlocked: sql<number>`${isBlocked}`.as('is_blocked'),
        isListed: sql<number>`${isListed}`.as('is_listed'),
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId)),
  ])

  if (added.length > 0) {
    return 'added'
  }

  if (states[0]?.isBlocked) {
    return 'blocked'
  }

  return states[0]?.isListed ? 'listed' : 'full'
}

export async function setOrganizationConnectorEnabled(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  enabled: boolean,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: enabled ? 'connector-on' : 'connector-off',
        subject: connector.title,
      },
      existsConnector(db, connector, ne(
        organizationConnectors.enabled,
        enabled,
      )),
    ),
    db
      .update(organizationConnectors)
      .set({ enabled })
      .where(isRow(connector)),
  ])
}

/** The chosen people stay saved while everyone can use the connector. */
export async function setOrganizationConnectorAccess(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  access: OrganizationConnectorAccess,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: access === 'chosen' ? 'access-chosen' : 'access-everyone',
        subject: connector.title,
      },
      existsConnector(db, connector, ne(
        organizationConnectors.access,
        access,
      )),
    ),
    db
      .update(organizationConnectors)
      .set({ access })
      .where(isRow(connector)),
  ])
}

export async function deleteOrganizationConnector(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'connector-deleted', subject: connector.title },
      existsConnector(db, connector),
    ),
    db.delete(organizationConnectorPeople)
      .where(eq(organizationConnectorPeople.connectorId, connector.id)),
    db.delete(organizationConnectorTools)
      .where(eq(organizationConnectorTools.connectorId, connector.id)),
    db.delete(organizationConnectors).where(isRow(connector)),
  ])
}

export async function listOrganizationConnectorPeople(
  db: DbClient,
  connector: OrganizationConnectorRow,
): Promise<OrganizationConnectorPersonItem[]> {
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(organizationConnectorPeople)
    .innerJoin(users, eq(users.id, organizationConnectorPeople.userId))
    .where(eq(organizationConnectorPeople.connectorId, connector.id))
    .orderBy(asc(users.name), asc(users.id))

  return rows.map(row => ({ ...row, id: String(row.id) }))
}

/**
 * Only a member can be chosen. Null for an address of nobody in the
 * organization, false when the person is on the list or the list is full.
 */
export async function addOrganizationConnectorPerson(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  email: string,
): Promise<boolean | null> {
  const isMember = and(
    eq(organizationMembers.organizationId, change.organizationId),
    eq(users.email, email.trim().toLowerCase()),
  )
  const [member] = await db
    .select({ userId: organizationMembers.userId })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .where(isMember)
    .limit(1)

  if (!member) {
    return null
  }

  const canAdd = sql`exists (
    select 1 from organization_members m
    where m.organization_id = ${change.organizationId}
      and m.user_id = ${member.userId}
  ) and not exists (
    select 1 from organization_connector_people p
    where p.connector_id = ${connector.id} and p.user_id = ${member.userId}
  ) and (
    select count(*) from organization_connector_people p
    where p.connector_id = ${connector.id}
  ) < ${MAX_ORGANIZATION_CONNECTOR_PEOPLE}`
  const [, added] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: 'person-added',
        subject: connector.title,
        memberUserId: member.userId,
      },
      and(existsConnector(db, connector), canAdd),
    ),
    db.insert(organizationConnectorPeople).select(db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: sql<Date>`unixepoch()`.as('created_at'),
        organizationId: organizationConnectors.organizationId,
        connectorId: sql<number>`${organizationConnectors.id}`
          .as('connector_id'),
        userId: sql<number>`${member.userId}`.as('user_id'),
      })
      .from(organizationConnectors)
      .where(and(isRow(connector), canAdd)))
      .returning({ id: organizationConnectorPeople.id }),
  ])

  return added.length > 0
}

export async function removeOrganizationConnectorPerson(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  userId: number,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: 'person-removed',
        subject: connector.title,
        memberUserId: userId,
      },
      sql`exists (
        select 1 from organization_connector_people p
        where p.connector_id = ${connector.id} and p.user_id = ${userId}
      )`,
    ),
    db.delete(organizationConnectorPeople).where(and(
      eq(organizationConnectorPeople.connectorId, connector.id),
      eq(organizationConnectorPeople.userId, userId),
    )),
  ])
}

export type OrganizationToolRow = Pick<
  typeof organizationConnectorTools.$inferSelect,
  'toolName' | 'definitionHash' | 'rule'
>

export async function listOrganizationConnectorTools(
  db: DbClient,
  connector: OrganizationConnectorRow,
): Promise<OrganizationToolRow[]> {
  return await db
    .select({
      toolName: organizationConnectorTools.toolName,
      definitionHash: organizationConnectorTools.definitionHash,
      rule: organizationConnectorTools.rule,
    })
    .from(organizationConnectorTools)
    .where(eq(organizationConnectorTools.connectorId, connector.id))
}

export function getToolsAction(
  tools: readonly ReviewedToolInput[],
): OrganizationConnectorAction {
  const [first] = tools

  return first && tools.every(({ rule }) => rule === first.rule)
    ? `tools-${first.rule}`
    : 'tools-reviewed'
}

/**
 * Saves the rules with the definitions that the page showed, all of them or
 * none. The tools go in as one JSON value because D1 takes about 100 values
 * in a statement. False means that the connector has too many tools.
 */
export async function saveOrganizationConnectorTools(
  db: DbClient,
  change: OrganizationPolicyChange,
  connector: OrganizationConnectorRow,
  tools: readonly ReviewedToolInput[],
): Promise<boolean> {
  const values = JSON.stringify(tools)
  const canSave = sql`exists (
    select 1 from organization_connectors c
    where c.id = ${connector.id}
      and c.organization_id = ${change.organizationId}
  ) and (
    select count(*) from organization_connector_tools t
    where t.connector_id = ${connector.id}
      and t.tool_name not in (
        select json_extract(value, '$.name') from json_each(${values})
      )
  ) + ${tools.length} <= ${MAX_ORGANIZATION_CONNECTOR_TOOLS}`
  const [, saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: getToolsAction(tools),
        subject: connector.title,
        toolName: tools.length === 1 ? tools[0]!.name : null,
        amount: tools.length,
      },
      canSave,
    ),
    db.insert(organizationConnectorTools)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`unixepoch()`.as('created_at'),
          updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
          organizationId: sql<number>`${change.organizationId}`
            .as('organization_id'),
          connectorId: sql<number>`${connector.id}`.as('connector_id'),
          toolName: sql<string>`json_extract(value, '$.name')`
            .as('tool_name'),
          definitionHash: sql<string>`json_extract(value, '$.definitionHash')`
            .as('definition_hash'),
          rule: sql<OrganizationToolRule>`json_extract(value, '$.rule')`
            .as('rule'),
        })
        .from(sql`json_each(${values})`)
        .where(canSave))
      .onConflictDoUpdate({
        target: [
          organizationConnectorTools.connectorId,
          organizationConnectorTools.toolName,
        ],
        set: {
          updatedAt: sql`excluded.updated_at`,
          definitionHash: sql`excluded.definition_hash`,
          rule: sql`excluded.rule`,
        },
      })
      .returning({ id: organizationConnectorTools.id }),
  ])

  return saved.length > 0
}

/** Nothing waits for a review any more. */
export async function clearUnreviewedTools(
  db: DbClient,
  connector: OrganizationConnectorRow,
): Promise<void> {
  await db
    .update(organizationConnectors)
    .set({ unreviewedSeenAt: null })
    .where(isRow(connector))
}

/** False means that the host is on the list or the list is full. */
export async function blockOrganizationHost(
  db: DbClient,
  change: OrganizationPolicyChange,
  host: string,
): Promise<boolean> {
  const { organizationId } = change
  const canBlock = sql`not exists (
    select 1 from organization_blocked_hosts b
    where b.organization_id = ${organizationId} and b.host = ${host}
  ) and (
    select count(*) from organization_blocked_hosts b
    where b.organization_id = ${organizationId}
  ) < ${MAX_ORGANIZATION_BLOCKED_HOSTS}`
  const [, added] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'host-blocked', subject: host },
      canBlock,
    ),
    db.insert(organizationBlockedHosts).select(db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: sql<Date>`unixepoch()`.as('created_at'),
        organizationId: organizations.id,
        host: sql<string>`${host}`.as('host'),
      })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), canBlock)))
      .returning({ id: organizationBlockedHosts.id }),
  ])

  return added.length > 0
}

/** The host that is free again, or null when it was not on the list. */
export async function unblockOrganizationHost(
  db: DbClient,
  change: OrganizationPolicyChange,
  blockedHostId: number,
): Promise<string | null> {
  const isHost = and(
    eq(organizationBlockedHosts.id, blockedHostId),
    eq(organizationBlockedHosts.organizationId, change.organizationId),
  )
  const [row] = await db
    .select({ host: organizationBlockedHosts.host })
    .from(organizationBlockedHosts)
    .where(isHost)
    .limit(1)

  if (!row) {
    return null
  }

  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'host-unblocked', subject: row.host },
      sql`exists (
        select 1 from organization_blocked_hosts b
        where b.id = ${blockedHostId}
          and b.organization_id = ${change.organizationId}
      )`,
    ),
    db.delete(organizationBlockedHosts).where(isHost),
  ])

  return row.host
}

export async function listOrganizationConnectorEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationConnectorEventItem[]> {
  const {
    actorUserId,
    memberUserId,
    organizationId: ownerId,
    ...columns
  } = getTableColumns(organizationConnectorEvents)
  const rows = await db
    .select({
      ...columns,
      actorName: sql<string | null>`(
        select name from ${users} where ${users.id} = ${actorUserId}
      )`,
      memberName: sql<string | null>`(
        select name from ${users} where ${users.id} = ${memberUserId}
      )`,
    })
    .from(organizationConnectorEvents)
    .where(eq(ownerId, organizationId))
    .orderBy(desc(organizationConnectorEvents.id))
    .limit(ORGANIZATION_CONNECTOR_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      id: String(row.id),
      createdAt: row.createdAt.toISOString(),
    }
  })
}

/** For the batch that deletes an organization. */
export function deleteConnectorsOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return ORGANIZATION_TABLES.map((table) => {
    return db.delete(table).where(eq(table.organizationId, organizationId))
  })
}

/** The rows of organizations that are gone. */
export async function deleteOrphanedOrganizationConnectors(
  db: DbClient,
): Promise<void> {
  for (const table of ORGANIZATION_TABLES) {
    await db.delete(table).where(notExists(db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, table.organizationId))))
  }
}

/** Somebody who comes back must be chosen again. */
export async function removePersonFromConnectors(
  db: DbClient,
  owner: { organizationId?: number, userId: number },
): Promise<void> {
  await db.delete(organizationConnectorPeople).where(and(
    eq(organizationConnectorPeople.userId, owner.userId),
    owner.organizationId === undefined
      ? undefined
      : eq(organizationConnectorPeople.organizationId, owner.organizationId),
  ))
}

/** The organizations keep the record without the person. */
export async function forgetPersonInConnectors(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.batch([
    db.delete(organizationConnectorPeople)
      .where(eq(organizationConnectorPeople.userId, userId)),
    db
      .update(organizationConnectorEvents)
      .set({ actorUserId: null })
      .where(eq(organizationConnectorEvents.actorUserId, userId)),
    db
      .update(organizationConnectorEvents)
      .set({ memberUserId: null })
      .where(eq(organizationConnectorEvents.memberUserId, userId)),
  ])
}

function isConnectorOf(organizationId: number, connectorId: number) {
  return and(
    eq(organizationConnectors.id, connectorId),
    eq(organizationConnectors.organizationId, organizationId),
  )
}

function isRow(connector: OrganizationConnectorRow) {
  return isConnectorOf(connector.organizationId, connector.id)
}

function existsConnector(
  db: DbClient,
  connector: OrganizationConnectorRow,
  condition?: SQL,
): SQL {
  return exists(db
    .select({ id: organizationConnectors.id })
    .from(organizationConnectors)
    .where(and(isRow(connector), condition)))
}
