import type {
  JoinableOrganization,
  OrganizationJoinRequestItem,
} from '#shared/types/organization-domains.d'
import type { SQL } from 'drizzle-orm'
import {
  and,
  asc,
  count,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import {
  ORGANIZATION_JOIN_REQUEST_RETENTION_DAYS,
  readEmailDomain,
} from '#shared/utils/organization-domains'
import {
  DEFAULT_ORGANIZATION_SEATS,
  buildOrganizationLogoPath,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import { isDomainActive } from '~~/server/utils/organizations/domains'

/**
 * How a person gets into an organization by their work email (BES-766). Every
 * write checks everything again in its own statement: the address is
 * verified, it is on a domain that the organization has proven, and nobody
 * refused or removed the person. So nothing that changed since the page
 * loaded, and no two requests at once, can let somebody in.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizationDomains,
  organizationInvitations,
  organizationJoinRequests,
  organizationMembers,
  organizations,
  users,
} = schema

const DAY_IN_MS = 24 * 60 * 60 * 1000
const REQUESTS_PAGE_SIZE = 200

/** A person cannot undo these. Only an invitation opens the way again. */
const CLOSED_STATUSES = ['declined', 'removed'] as const

export interface Joiner {
  userId: number
  /** Verified, in lower case, as `loadOrganizationAccess` reads it. */
  email: string
}

function isMember(
  db: DbClient,
  organizationId: number | typeof organizations.id,
  userId: number | typeof users.id,
): SQL {
  return exists(db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .where(and(
      eq(organizationMembers.organizationId, organizationId),
      eq(organizationMembers.userId, userId),
    )))
}

/**
 * The organization that this address opens, or null. A domain belongs to one
 * organization, so there is at most one. Somebody who was removed from it
 * sees nothing.
 */
export async function findJoinableOrganization(
  db: DbClient,
  joiner: Joiner,
): Promise<JoinableOrganization | null> {
  const domain = readEmailDomain(joiner.email)

  if (!domain) {
    return null
  }

  const [row] = await db
    .select({
      organizationId: organizations.id,
      organizationName: organizations.name,
      slug: organizations.slug,
      logo: organizations.logo,
      joinMode: organizationDomains.joinMode,
      status: organizationJoinRequests.status,
      requestedAt: organizationJoinRequests.updatedAt,
    })
    .from(organizationDomains)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationDomains.organizationId),
    )
    .leftJoin(organizationJoinRequests, and(
      eq(organizationJoinRequests.organizationId, organizations.id),
      eq(organizationJoinRequests.userId, joiner.userId),
    ))
    .where(and(
      eq(organizationDomains.domain, domain),
      isDomainActive(),
      isNull(organizations.suspendedAt),
      sql`not ${isMember(db, organizations.id, joiner.userId)}`,
    ))
    .limit(1)

  if (!row || row.status === 'removed') {
    return null
  }

  return {
    organizationId: String(row.organizationId),
    organizationName: row.organizationName,
    logoUrl: row.logo ? buildOrganizationLogoPath(row.slug, row.logo) : null,
    domain,
    joinMode: row.joinMode,
    requestState: row.status === 'pending' || row.status === 'declined'
      ? row.status
      : 'none',
  }
}

/**
 * True for a free seat. Members and open invitations take seats, except an
 * invitation to this person, which `addMember` closes.
 */
function hasFreeSeat(email: string): SQL {
  const now = Math.floor(Date.now() / 1000)

  return sql`(
    select count(*) from ${organizationMembers}
    where organization_id = ${organizations.id}
  ) + (
    select count(*) from ${organizationInvitations}
    where organization_id = ${organizations.id}
      and status = 'pending'
      and expires_at > ${now}
      and email <> ${email}
  ) < coalesce(${organizations.seats}, ${DEFAULT_ORGANIZATION_SEATS})`
}

/**
 * The person has this verified address now, and the address opens this
 * organization now. `lower` in SQLite changes ASCII letters only, so a letter
 * that merely looks like one of the domain never matches.
 */
function isAddressOfOrganization(
  joiner: Joiner,
  domain: string,
  organizationId: number,
): SQL {
  return and(
    eq(users.id, joiner.userId),
    eq(users.emailVerified, true),
    sql`lower(${users.email}) = ${joiner.email}`,
    eq(organizationDomains.domain, domain),
    eq(organizationDomains.organizationId, organizationId),
    isDomainActive(),
    isNull(organizations.suspendedAt),
  )!
}

function selectEligible(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
  condition: SQL | undefined,
) {
  const domain = readEmailDomain(joiner.email) ?? ''

  return db
    .select({ id: users.id })
    .from(users)
    .innerJoin(organizationDomains, sql`true`)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationDomains.organizationId),
    )
    .where(and(
      isAddressOfOrganization(joiner, domain, organizationId),
      condition,
    ))
}

function findRequest(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
  condition: SQL,
) {
  return db
    .select({ id: organizationJoinRequests.id })
    .from(organizationJoinRequests)
    .where(and(
      eq(organizationJoinRequests.organizationId, organizationId),
      eq(organizationJoinRequests.userId, joiner.userId),
      condition,
    ))
}

/**
 * Adds the person as a member in one statement and then closes what they had
 * open: the request, and an invitation that would hold a second seat.
 */
async function addMember(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
  condition: SQL,
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000)
  const added = await db.all(sql`
    insert into ${organizationMembers}
      (created_at, updated_at, organization_id, user_id, role)
    select ${now}, ${now}, ${organizationId}, ${joiner.userId}, 'member'
    where ${exists(selectEligible(
      db,
      joiner,
      organizationId,
      and(condition, hasFreeSeat(joiner.email)),
    ))}
    on conflict do nothing
    returning id
  `)

  if (added.length === 0) {
    return false
  }

  await db.batch([
    db.delete(organizationJoinRequests).where(and(
      eq(organizationJoinRequests.organizationId, organizationId),
      eq(organizationJoinRequests.userId, joiner.userId),
    )),
    db.update(organizationInvitations).set({ status: 'canceled' }).where(and(
      eq(organizationInvitations.organizationId, organizationId),
      eq(organizationInvitations.email, joiner.email),
      eq(organizationInvitations.status, 'pending'),
    )),
  ])

  return true
}

/** Lets the person in where the owner chose that nobody has to approve. */
export async function joinOrganization(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
): Promise<boolean> {
  return await addMember(db, joiner, organizationId, and(
    eq(organizationDomains.joinMode, 'join'),
    notExists(findRequest(
      db,
      joiner,
      organizationId,
      inArray(organizationJoinRequests.status, [...CLOSED_STATUSES]),
    )),
  )!)
}

/**
 * An invitation that this address can accept now. One whose inviter has lost
 * the right to invite does not count, because nobody could accept it.
 */
export async function findOpenInvitation(
  db: DbClient,
  organizationId: number,
  email: string,
): Promise<number | null> {
  const [invitation] = await selectOpenInvitation(db, organizationId, email)

  return invitation?.id ?? null
}

function selectOpenInvitation(
  db: DbClient,
  organizationId: number,
  email: string,
) {
  return db
    .select({ id: organizationInvitations.id })
    .from(organizationInvitations)
    .innerJoin(organizationMembers, and(
      eq(
        organizationMembers.organizationId,
        organizationInvitations.organizationId,
      ),
      eq(organizationMembers.userId, organizationInvitations.inviterId),
      or(
        eq(organizationMembers.role, 'owner'),
        and(
          eq(organizationMembers.role, 'admin'),
          ne(organizationInvitations.role, 'owner'),
        ),
      ),
    ))
    .where(and(
      eq(organizationInvitations.organizationId, organizationId),
      eq(organizationInvitations.email, email),
      eq(organizationInvitations.status, 'pending'),
      gt(organizationInvitations.expiresAt, new Date()),
    ))
    .limit(1)
}

/** True for a person who was declined or removed. */
export async function isWayBackClosed(
  db: DbClient,
  organizationId: number,
  userId: number,
): Promise<boolean> {
  const [request] = await db
    .select({ id: organizationJoinRequests.id })
    .from(organizationJoinRequests)
    .where(and(
      eq(organizationJoinRequests.organizationId, organizationId),
      eq(organizationJoinRequests.userId, userId),
      inArray(organizationJoinRequests.status, [...CLOSED_STATUSES]),
    ))
    .limit(1)

  return request !== undefined
}

/**
 * Lets in a person whom the company signed in just now (BES-767). The mode of
 * the domain does not matter: the company vouches for the person today, and
 * not only for an address that was confirmed once. Somebody with an open
 * invitation accepts it instead, because it may give another role.
 */
export async function joinBySignIn(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
): Promise<boolean> {
  return await addMember(db, joiner, organizationId, and(
    notExists(selectOpenInvitation(db, organizationId, joiner.email)),
    notExists(findRequest(
      db,
      joiner,
      organizationId,
      inArray(organizationJoinRequests.status, [...CLOSED_STATUSES]),
    )),
  )!)
}

/** Lets a person in whose request is still open. */
export async function approveJoinRequest(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
): Promise<boolean> {
  return await addMember(db, joiner, organizationId, exists(findRequest(
    db,
    joiner,
    organizationId,
    eq(organizationJoinRequests.status, 'pending'),
  )))
}

/** Saves the request, or opens a canceled one again. */
export async function requestToJoin(
  db: DbClient,
  joiner: Joiner,
  organizationId: number,
): Promise<number | null> {
  const now = Math.floor(Date.now() / 1000)
  const [saved] = await db.all<{ id: number }>(sql`
    insert into ${organizationJoinRequests}
      (created_at, updated_at, organization_id, user_id, status)
    select ${now}, ${now}, ${organizationId}, ${joiner.userId}, 'pending'
    where ${exists(selectEligible(
      db,
      joiner,
      organizationId,
      sql`not ${isMember(db, organizationId, joiner.userId)}`,
    ))}
    on conflict (organization_id, user_id) do update
      set status = 'pending', updated_at = ${now}
      where status in ('pending', 'canceled')
    returning id
  `)

  return saved?.id ?? null
}

/**
 * Takes back every open request of the person, also one that their address or
 * the domain does not open any more. The rows stay until the sweep deletes
 * them, because they hold the time of the last email.
 */
export async function cancelJoinRequests(
  db: DbClient,
  userId: number,
): Promise<number[]> {
  const rows = await db
    .update(organizationJoinRequests)
    .set({ status: 'canceled' })
    .where(and(
      eq(organizationJoinRequests.userId, userId),
      eq(organizationJoinRequests.status, 'pending'),
    ))
    .returning({ organizationId: organizationJoinRequests.organizationId })

  return rows.map(row => row.organizationId)
}

interface OpenJoinRequest extends Joiner {
  id: number
  name: string
  requestedAt: Date
}

/**
 * The open requests of people whose address is still verified and still on a
 * proven domain. The others wait unseen, and nobody can approve them.
 */
export async function listOpenJoinRequests(
  db: DbClient,
  organizationId: number,
  requestId?: number,
): Promise<OpenJoinRequest[]> {
  const rows = await db
    .select({
      id: organizationJoinRequests.id,
      userId: users.id,
      name: users.name,
      email: users.email,
      requestedAt: organizationJoinRequests.updatedAt,
    })
    .from(organizationJoinRequests)
    .innerJoin(users, eq(users.id, organizationJoinRequests.userId))
    .innerJoin(organizationDomains, and(
      eq(
        organizationDomains.organizationId,
        organizationJoinRequests.organizationId,
      ),
      sql`lower(substr(${users.email}, instr(${users.email}, '@') + 1))
        = ${organizationDomains.domain}`,
    ))
    .where(and(
      eq(organizationJoinRequests.organizationId, organizationId),
      eq(organizationJoinRequests.status, 'pending'),
      eq(users.emailVerified, true),
      isDomainActive(),
      requestId === undefined
        ? undefined
        : eq(organizationJoinRequests.id, requestId),
      sql`not ${exists(db
        .select({ id: organizationMembers.id })
        .from(organizationMembers)
        .where(and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, users.id),
        )))}`,
    ))
    .orderBy(
      asc(organizationJoinRequests.updatedAt),
      asc(organizationJoinRequests.id),
    )
    .limit(REQUESTS_PAGE_SIZE)

  return rows.map(row => ({ ...row, email: row.email.toLowerCase() }))
}

export function toJoinRequestItem(
  request: OpenJoinRequest,
): OrganizationJoinRequestItem {
  return {
    id: String(request.id),
    name: request.name,
    email: request.email,
    requestedAt: request.requestedAt.toISOString(),
  }
}

/**
 * Refuses nothing for somebody who is a member already: another manager may
 * approve the same request at this moment.
 */
export async function declineJoinRequest(
  db: DbClient,
  organizationId: number,
  requestId: number,
): Promise<boolean> {
  const rows = await db
    .update(organizationJoinRequests)
    .set({ status: 'declined' })
    .where(and(
      eq(organizationJoinRequests.id, requestId),
      eq(organizationJoinRequests.organizationId, organizationId),
      eq(organizationJoinRequests.status, 'pending'),
      notExists(db
        .select({ id: organizationMembers.id })
        .from(organizationMembers)
        .where(and(
          eq(organizationMembers.organizationId, organizationId),
          eq(organizationMembers.userId, organizationJoinRequests.userId),
        ))),
    ))
    .returning({ id: organizationJoinRequests.id })

  return rows.length > 0
}

/**
 * Somebody who was removed must not come straight back through the domain. It
 * runs before the membership goes, so there is no moment in between.
 */
export async function closeWayBack(
  db: DbClient,
  organizationId: number,
  userId: number,
): Promise<void> {
  await db
    .insert(organizationJoinRequests)
    .values({ organizationId, userId, status: 'removed' })
    .onConflictDoUpdate({
      target: [
        organizationJoinRequests.organizationId,
        organizationJoinRequests.userId,
      ],
      set: { status: 'removed', updatedAt: new Date() },
    })
}

/** An accepted invitation settles a request, a refusal and a removal. */
export async function deleteJoinRequest(
  db: DbClient,
  organizationId: number,
  userId: number,
): Promise<void> {
  await db.delete(organizationJoinRequests).where(and(
    eq(organizationJoinRequests.organizationId, organizationId),
    eq(organizationJoinRequests.userId, userId),
  ))
}

export async function deleteJoinRequestsOfUser(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db
    .delete(organizationJoinRequests)
    .where(eq(organizationJoinRequests.userId, userId))
}

/** A refusal and a removal stay: without them the person could join again. */
export async function deleteOldJoinRequests(
  db: DbClient,
  now: Date,
): Promise<void> {
  await db.delete(organizationJoinRequests).where(and(
    inArray(organizationJoinRequests.status, ['pending', 'canceled']),
    lt(
      organizationJoinRequests.updatedAt,
      new Date(
        now.getTime() - ORGANIZATION_JOIN_REQUEST_RETENTION_DAYS * DAY_IN_MS,
      ),
    ),
  ))
}

/**
 * Takes the turn to send one email about the requests of an organization, or
 * refuses it when the last one went out within the hour. The check and the
 * mark are one statement, like the limits of the invitation emails.
 */
export async function claimJoinRequestEmail(
  db: DbClient,
  organizationId: number,
  requestId: number,
): Promise<boolean> {
  const now = new Date()
  const requests = organizationJoinRequests
  const rows = await db.all(sql`
    update ${requests} set notified_at = ${Math.floor(now.getTime() / 1000)}
    where id = ${requestId} and status = 'pending' and not exists (
      select 1 from ${requests} as recent
      where recent.organization_id = ${organizationId}
        and recent.notified_at > ${Math.floor(now.getTime() / 1000) - 3600}
    )
    returning id
  `)

  return rows.length > 0
}

/** The people who can answer a request, owners first. */
export async function listJoinRequestRecipients(
  db: DbClient,
  organizationId: number,
  limit: number,
): Promise<{ email: string }[]> {
  return await db
    .select({ email: users.email })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .where(and(
      eq(organizationMembers.organizationId, organizationId),
      ne(organizationMembers.role, 'member'),
      eq(users.emailVerified, true),
    ))
    .orderBy(
      sql`case ${organizationMembers.role} when 'owner' then 0 else 1 end`,
      asc(organizationMembers.id),
    )
    .limit(limit)
}

/** Why `addMember` refused, for a person whose address still opens it. */
export async function isOrganizationFull(
  db: DbClient,
  organizationId: number,
  email: string,
): Promise<boolean> {
  const [row] = await db
    .select({ total: count() })
    .from(organizations)
    .where(and(eq(organizations.id, organizationId), hasFreeSeat(email)))

  return row?.total === 0
}
