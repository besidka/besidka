import type {
  DirectoryOrganizationState,
  MemberConnectorRequest,
  OrganizationConnectorRequestItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, asc, desc, eq, exists, isNull, lt, sql } from 'drizzle-orm'
import {
  CONNECTOR_REQUEST_RETENTION_DAYS,
  MAX_OPEN_CONNECTOR_REQUESTS,
} from '#shared/utils/organization-connectors'
import * as schema from '~~/server/db/schema'
import {
  hashConnectorAddress,
  readAddressHost,
} from '~~/server/utils/organizations/connector-address'
import {
  judgeConnector,
  judgeListedAddress,
  loadOrganizationConnectorRules,
} from '~~/server/utils/organizations/connector-rules'
import {
  buildHostBlock,
  isAddressListed,
  isHostBlocked,
  isOpenRequestOf,
  recordConnectorEvent,
} from '~~/server/utils/organizations/connector-store'

/**
 * Members ask for a connector that the organization does not allow, and its
 * owners and admins answer (BES-821). A member reads and deletes only rows
 * with their own id, and never writes an answer. See "Requests" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

export type ConnectorRequestRow
  = typeof schema.organizationConnectorRequests.$inferSelect

export interface RequestedAddress {
  url: string
  title: string
  presetId: string | null
  /** Off when the member typed an address that the directory does not have. */
  isFromDirectory: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000
const REQUESTS_LIMIT = 500

const {
  connectors,
  organizationConnectorRequests,
  organizationConnectors,
  organizationMembers,
  organizations,
  users,
} = schema

export type AskResult = 'asked' | 'open' | 'full' | 'refused'

/**
 * Saves a request, or opens an answered one for the same address again.
 * Everything that has to be true is in the one statement, so requests at the
 * same moment cannot pass the limit. `refused` means that something changed
 * since the caller looked.
 */
export async function askForConnector(
  db: DbClient,
  person: { organizationId: number, userId: number },
  address: RequestedAddress,
  reason: string,
): Promise<AskResult> {
  const { organizationId, userId } = person
  const host = readAddressHost(address.url)
  const addressHash = await hashConnectorAddress(organizationId, address.url)
  const urlEncrypted = await useEncryptText(address.url)
  const now = Math.floor(Date.now() / 1000)
  const isMine = and(
    isOpenRequestOf(organizationId),
    eq(organizationConnectorRequests.userId, userId),
  )
  const saved = await db.all(sql`
    insert into ${organizationConnectorRequests} (
      created_at, updated_at, organization_id, user_id, title, host,
      url_encrypted, address_hash, preset_id, is_from_directory, reason,
      status
    )
    select ${now}, ${now}, ${organizations.id}, ${userId}, ${address.title},
      ${host}, ${urlEncrypted}, ${addressHash}, ${address.presetId},
      ${address.isFromDirectory ? 1 : 0}, ${reason}, 'pending'
    from ${organizations}
    where ${organizations.id} = ${organizationId}
      and ${organizations.suspendedAt} is null
      and coalesce(${organizations.connectorRequestsOff}, 0) = 0
      and exists (
        select 1 from organization_members m
        where m.organization_id = ${organizationId}
          and m.user_id = ${userId}
          and m.role = 'member'
      )
      and not ${isAddressListed(organizationId, addressHash)}
      and not ${isHostBlocked(organizationId, host)}
      and (
        select count(*) from organization_connector_requests r
        where r.organization_id = ${organizationId}
          and r.user_id = ${userId}
          and r.status = 'pending'
      ) < ${MAX_OPEN_CONNECTOR_REQUESTS}
    on conflict (organization_id, user_id, address_hash) do update set
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      title = excluded.title,
      url_encrypted = excluded.url_encrypted,
      preset_id = excluded.preset_id,
      is_from_directory = excluded.is_from_directory,
      reason = excluded.reason,
      status = 'pending',
      answer_note = null,
      answered_at = null
      where status <> 'pending'
    returning id
  `)

  if (saved.length > 0) {
    return 'asked'
  }

  const open = await db
    .select({ addressHash: organizationConnectorRequests.addressHash })
    .from(organizationConnectorRequests)
    .where(isMine)

  if (open.some(request => request.addressHash === addressHash)) {
    return 'open'
  }

  return open.length >= MAX_OPEN_CONNECTOR_REQUESTS ? 'full' : 'refused'
}

/**
 * The requests of one person, the newest first. An approved one is left out
 * once the person has signed in, because the connector itself is there.
 * `connectorIds` has their personal connections by the hash of the address.
 * The host is written with its table, because Drizzle leaves the table out in
 * a selected field, and `host` alone would be the one of the blocked list.
 */
export async function readMemberConnectorRequests(
  db: DbClient,
  person: { organizationId: number, userId: number },
  connectorIds: ReadonlyMap<string, string>,
): Promise<{ canAsk: boolean, requests: MemberConnectorRequest[] }> {
  const { organizationId, userId } = person
  const requests = organizationConnectorRequests
  const requestHost = sql`${requests}.${sql.identifier(requests.host.name)}`
  const [organizationRows, rows] = await db.batch([
    db
      .select({ id: organizations.id })
      .from(organizations)
      .innerJoin(organizationMembers, and(
        eq(organizationMembers.organizationId, organizations.id),
        eq(organizationMembers.userId, userId),
        eq(organizationMembers.role, 'member'),
      ))
      .where(and(
        eq(organizations.id, organizationId),
        isNull(organizations.suspendedAt),
        sql`coalesce(${organizations.connectorRequestsOff}, 0) = 0`,
      ))
      .limit(1),
    db
      .select({
        id: requests.id,
        title: requests.title,
        host: requests.host,
        addressHash: requests.addressHash,
        presetId: requests.presetId,
        status: requests.status,
        reason: requests.reason,
        answerNote: requests.answerNote,
        createdAt: requests.createdAt,
        answeredAt: requests.answeredAt,
        isBlocked: sql<number>`exists (
          select 1 from organization_blocked_hosts b
          where b.organization_id = ${organizationId}
            and (
              b.host = ${requestHost}
              or substr(${requestHost}, -length(b.host) - 1)
                = '.' || b.host
            )
        )`.as('is_blocked'),
      })
      .from(requests)
      .where(and(
        eq(requests.organizationId, organizationId),
        eq(requests.userId, userId),
        sql`not (${requests.status} = 'approved' and ${exists(db
          .select({ id: connectors.id })
          .from(connectors)
          .innerJoin(organizationConnectors, eq(
            organizationConnectors.id,
            connectors.organizationConnectorId,
          ))
          .where(and(
            eq(connectors.userId, userId),
            eq(organizationConnectors.organizationId, organizationId),
            sql`${organizationConnectors.addressHash}
              = ${requests.addressHash}`,
          )))})`,
      ))
      .orderBy(desc(requests.createdAt), desc(requests.id)),
  ])

  return {
    canAsk: organizationRows.length > 0,
    requests: rows.map(({ addressHash, createdAt, answeredAt, ...row }) => {
      return {
        ...row,
        connectorId: connectorIds.get(addressHash) ?? null,
        id: String(row.id),
        isBlocked: Boolean(row.isBlocked),
        requestedAt: createdAt.toISOString(),
        answeredAt: answeredAt?.toISOString() ?? null,
      }
    }),
  }
}

/** False for a request of somebody else and for an answered one. */
export async function takeBackConnectorRequest(
  db: DbClient,
  person: { organizationId: number, userId: number },
  requestId: number,
): Promise<boolean> {
  const rows = await db
    .delete(organizationConnectorRequests)
    .where(and(
      eq(organizationConnectorRequests.id, requestId),
      eq(organizationConnectorRequests.userId, person.userId),
      isOpenRequestOf(person.organizationId),
    ))
    .returning({ id: organizationConnectorRequests.id })

  return rows.length > 0
}

/** The open requests, one item for an address with everybody who asks. */
export async function listConnectorRequests(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationConnectorRequestItem[]> {
  const requests = organizationConnectorRequests
  const rows = await db
    .select({
      id: requests.id,
      title: requests.title,
      host: requests.host,
      urlEncrypted: requests.urlEncrypted,
      addressHash: requests.addressHash,
      presetId: requests.presetId,
      isFromDirectory: requests.isFromDirectory,
      reason: requests.reason,
      requestedAt: requests.createdAt,
      userId: requests.userId,
      name: users.name,
      email: users.email,
    })
    .from(requests)
    .innerJoin(users, eq(users.id, requests.userId))
    .where(isOpenRequestOf(organizationId))
    .orderBy(asc(requests.createdAt), asc(requests.id))
    .limit(REQUESTS_LIMIT)
  const items = new Map<string, OrganizationConnectorRequestItem>()

  for (const row of rows) {
    const item = items.get(row.addressHash) ?? {
      id: String(row.id),
      title: row.title,
      host: row.host,
      address: await useDecryptText(row.urlEncrypted),
      presetId: row.presetId,
      isFromDirectory: !!row.isFromDirectory,
      people: [],
    }

    if (row.isFromDirectory && !item.isFromDirectory) {
      item.id = String(row.id)
      item.title = row.title
      item.presetId = row.presetId
      item.isFromDirectory = true
    }

    item.people.push({
      id: String(row.userId),
      name: row.name,
      email: row.email,
      reason: row.reason,
      requestedAt: row.requestedAt.toISOString(),
    })
    items.set(row.addressHash, item)
  }

  return [...items.values()]
}

export async function findOpenConnectorRequest(
  db: DbClient,
  organizationId: number,
  requestId: number,
): Promise<ConnectorRequestRow | null> {
  const [row] = await db
    .select()
    .from(organizationConnectorRequests)
    .where(and(
      eq(organizationConnectorRequests.id, requestId),
      isOpenRequestOf(organizationId),
    ))
    .limit(1)

  return row ?? null
}

export interface DeclineResult {
  state: 'declined' | 'gone' | 'full'
  declinedUserIds: number[]
}

/**
 * Declines every open request for the address. With `isBlocking` the host is
 * blocked in the same batch, and only while a request is still open: somebody
 * else may have put the connector on the list a moment ago. `full` means that
 * the list of blocked hosts has no room, and then nothing changes.
 */
export async function declineConnectorRequest(
  db: DbClient,
  change: OrganizationPolicyChange,
  request: ConnectorRequestRow,
  answer: { note: string | null, isBlocking: boolean },
): Promise<DeclineResult> {
  const { organizationId } = change
  const isForAddress = and(
    isOpenRequestOf(organizationId),
    eq(organizationConnectorRequests.addressHash, request.addressHash),
  )
  const isOpen = exists(db
    .select({ id: organizationConnectorRequests.id })
    .from(organizationConnectorRequests)
    .where(isForAddress))
  const isReady = answer.isBlocking
    ? isHostBlocked(organizationId, request.host)
    : undefined
  const record = recordConnectorEvent(
    db,
    change,
    { action: 'request-declined', subject: request.title },
    and(isOpen, isReady),
  )
  const decline = db
    .update(organizationConnectorRequests)
    .set({
      status: 'declined',
      answerNote: answer.note,
      answeredAt: new Date(),
    })
    .where(and(isForAddress, isReady))
    .returning({ userId: organizationConnectorRequests.userId })

  if (!answer.isBlocking) {
    const [, declined] = await db.batch([record, decline])

    return toDeclineResult(declined)
  }

  const hostBlock = buildHostBlock(db, change, request.host, isOpen)
  const [, , , declined, others, left] = await db.batch([
    hostBlock.record,
    hostBlock.block,
    record,
    decline,
    hostBlock.declineRequests,
    db
      .select({ id: organizationConnectorRequests.id })
      .from(organizationConnectorRequests)
      .where(isForAddress)
      .limit(1),
    hostBlock.deleteAccounts,
    hostBlock.deleteApps,
  ])

  return left.length > 0
    ? { state: 'full', declinedUserIds: [] }
    : toDeclineResult([...declined, ...others])
}

function toDeclineResult(rows: readonly { userId: number }[]): DeclineResult {
  return {
    state: rows.length > 0 ? 'declined' : 'gone',
    declinedUserIds: [...new Set(rows.map(({ userId }) => userId))],
  }
}

/** Open requests stay, so an owner or admin can still answer them. */
export async function setConnectorRequestsOn(
  db: DbClient,
  change: OrganizationPolicyChange,
  areRequestsOn: boolean,
): Promise<void> {
  const isOff = areRequestsOn ? 0 : 1

  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: areRequestsOn ? 'requests-on' : 'requests-off' },
      sql`coalesce(${organizations.connectorRequestsOff}, 0) <> ${isOff}`,
    ),
    db
      .update(organizations)
      .set({ connectorRequestsOff: !areRequestsOn })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

export async function deleteOldConnectorRequests(
  db: DbClient,
  now: Date,
): Promise<void> {
  await db.delete(organizationConnectorRequests).where(lt(
    organizationConnectorRequests.answeredAt,
    new Date(now.getTime() - CONNECTOR_REQUEST_RETENTION_DAYS * DAY_MS),
  ))
}

export type DirectoryStateReader = (
  url: string,
) => Promise<DirectoryOrganizationState>

/**
 * What the organization says about the addresses of the directory, for one
 * person. The rules are read once for the whole page.
 */
export async function createDirectoryStateReader(
  db: DbClient,
  person: { organizationId: number, userId: number },
): Promise<DirectoryStateReader> {
  const { organizationId, userId } = person
  const [rules, open] = await Promise.all([
    loadOrganizationConnectorRules(db, {
      organizationId,
      userId,
      addressHashes: [],
    }),
    db
      .select({ addressHash: organizationConnectorRequests.addressHash })
      .from(organizationConnectorRequests)
      .where(and(
        isOpenRequestOf(organizationId),
        eq(organizationConnectorRequests.userId, userId),
      )),
  ])
  const requested = new Set(open.map(({ addressHash }) => addressHash))

  return async (url) => {
    const addressHash = await hashConnectorAddress(organizationId, url)
    const { refusal } = judgeConnector(rules, {
      host: readAddressHost(url),
      addressHash,
      organizationConnectorId: null,
      isShared: false,
      appRevision: null,
    })
    const listed = rules.listed.find((connector) => {
      return connector.addressHash === addressHash
    })

    return {
      refusal,
      organizationConnectorId: listed
        && judgeListedAddress(rules, listed).refusal === null
        ? String(listed.id)
        : null,
      isRequested: requested.has(addressHash),
    }
  }
}
