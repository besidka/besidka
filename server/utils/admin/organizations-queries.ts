import type {
  AdminOrganizationDetail,
  AdminOrganizationList,
  AdminOrganizationOwner,
  AdminOrganizationSummary,
} from '#shared/types/admin-organizations.d'
import type { SQL } from 'drizzle-orm'
import { and, count, desc, eq, gt, or, sql } from 'drizzle-orm'
import {
  ADMIN_ORGANIZATIONS_PAGE_SIZE,
  ADMIN_ORGANIZATION_DETAIL_OWNERS_LIMIT,
  ADMIN_ORGANIZATION_OWNERS_LIMIT,
} from '#shared/utils/features/admin-schemas'
import * as schema from '~~/server/db/schema'
import { toDay } from '~~/server/utils/admin/users-queries'
import { containsText } from '~~/server/utils/db/like'
import { getOrganizationSeats } from '~~/server/utils/organizations/access'
import { loadOrganizationStorage } from '~~/server/utils/organizations/storage'
import { toBlockedFeatures } from '~~/server/utils/organizations/policy'

/**
 * What the site admin sees of organizations (BES-764): the owners, numbers
 * and the settings of the site admin. Never select a key, a chat, a project,
 * a file or the other members here. See "Site admin" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizationInvitations,
  organizationMembers,
  organizations,
  users,
} = schema

const organizationColumns = {
  id: organizations.id,
  name: organizations.name,
  slug: organizations.slug,
  seats: organizations.seats,
  createdAt: organizations.createdAt,
  suspendedAt: organizations.suspendedAt,
}

interface OrganizationRow {
  id: number
  name: string
  slug: string
  seats: number | null
  createdAt: Date
  suspendedAt: Date | null
}

interface OrganizationPeopleRow {
  organizationId: number
  userId: number
  name: string
  email: string
  position: number
  ownersTotal: number
}

interface OrganizationPeople {
  owners: AdminOrganizationOwner[]
  ownersTotal: number
}

function buildOrganizationFilter(query: string | undefined): SQL | undefined {
  const text = query?.trim()

  if (!text) {
    return undefined
  }

  const id = /^\d+$/.test(text) ? Number(text) : null

  return or(
    containsText(organizations.name, text),
    containsText(organizations.slug, text),
    sql`exists (
      select 1 from ${organizationMembers}
      inner join ${users} on ${users.id} = ${organizationMembers.userId}
      where ${organizationMembers.organizationId} = ${organizations.id}
        and ${organizationMembers.role} = 'owner'
        and ${containsText(users.email, text)}
    )`,
    id !== null && Number.isSafeInteger(id)
      ? eq(organizations.id, id)
      : undefined,
  )
}

/** The first owners of each organization, in one query for the page. */
async function readOwners(
  db: DbClient,
  organizationIds: number[],
  limit: number,
): Promise<Map<number, OrganizationPeople>> {
  const people = new Map<number, OrganizationPeople>()

  if (organizationIds.length === 0) {
    return people
  }

  const ids = sql.join(organizationIds.map(id => sql`${id}`), sql`, `)
  const rows = await db.all<OrganizationPeopleRow>(sql`
    select * from (
      select
        owners.organization_id as organizationId,
        owners.user_id as userId,
        people.name as name,
        people.email as email,
        row_number() over (
          partition by owners.organization_id order by owners.id
        ) as position,
        count(*) over (
          partition by owners.organization_id
        ) as ownersTotal
      from organization_members owners
      inner join users people on people.id = owners.user_id
      where owners.role = 'owner' and owners.organization_id in (${ids})
    )
    where position <= ${limit}
    order by organizationId, position
  `)

  for (const row of rows) {
    const entry = people.get(row.organizationId)
      ?? { owners: [], ownersTotal: row.ownersTotal }

    entry.owners.push({ id: row.userId, name: row.name, email: row.email })
    people.set(row.organizationId, entry)
  }

  return people
}

function toSummary(
  row: OrganizationRow,
  members: number,
  people: OrganizationPeople | undefined,
): AdminOrganizationSummary {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdDay: toDay(row.createdAt) ?? '',
    isSuspended: row.suspendedAt !== null,
    seats: getOrganizationSeats(row),
    members,
    owners: people?.owners ?? [],
    ownersTotal: people?.ownersTotal ?? 0,
  }
}

/** One page of organizations, newest first. */
export async function listAdminOrganizations(
  db: DbClient,
  input: { page: number, query?: string },
): Promise<AdminOrganizationList> {
  const filter = buildOrganizationFilter(input.query)
  const [rows, totals] = await db.batch([
    db
      .select({
        ...organizationColumns,
        members: sql<number>`(
          select count(*) from ${organizationMembers}
          where ${organizationMembers.organizationId} = ${organizations.id}
        )`,
      })
      .from(organizations)
      .where(filter)
      .orderBy(desc(organizations.id))
      .limit(ADMIN_ORGANIZATIONS_PAGE_SIZE)
      .offset((input.page - 1) * ADMIN_ORGANIZATIONS_PAGE_SIZE),
    db.select({ total: count() }).from(organizations).where(filter),
  ])
  const total = totals[0]?.total ?? 0
  const people = await readOwners(
    db,
    rows.map(row => row.id),
    ADMIN_ORGANIZATION_OWNERS_LIMIT,
  )

  return {
    page: input.page,
    pageSize: ADMIN_ORGANIZATIONS_PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(total / ADMIN_ORGANIZATIONS_PAGE_SIZE)),
    total,
    organizations: rows.map((row) => {
      return toSummary(row, Number(row.members), people.get(row.id))
    }),
  }
}

/** Null when the organization does not exist. */
export async function getAdminOrganizationDetail(
  db: DbClient,
  organizationId: number,
): Promise<AdminOrganizationDetail | null> {
  const [[row], roles, [invitations]] = await db.batch([
    db
      .select({
        ...organizationColumns,
        siteFeatureRules: organizations.siteFeatureRules,
        storageLimitBytes: organizations.storageLimitBytes,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1),
    db
      .select({ role: organizationMembers.role, total: count() })
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, organizationId))
      .groupBy(organizationMembers.role),
    db
      .select({ total: count() })
      .from(organizationInvitations)
      .where(and(
        eq(organizationInvitations.organizationId, organizationId),
        eq(organizationInvitations.status, 'pending'),
        gt(organizationInvitations.expiresAt, new Date()),
      )),
  ])

  if (!row) {
    return null
  }

  const people = await readOwners(
    db,
    [organizationId],
    ADMIN_ORGANIZATION_DETAIL_OWNERS_LIMIT,
  )
  const storage = await loadOrganizationStorage(db, organizationId)
  const membersByRole = { owner: 0, admin: 0, member: 0 }

  for (const { role, total } of roles) {
    membersByRole[role] = total
  }

  return {
    ...toSummary(
      row,
      membersByRole.owner + membersByRole.admin + membersByRole.member,
      people.get(organizationId),
    ),
    isDefaultSeats: row.seats === null,
    storage,
    isDefaultStorage: row.storageLimitBytes === null,
    suspendedDay: toDay(row.suspendedAt),
    membersByRole,
    openInvitations: invitations?.total ?? 0,
    blockedFeatures: [...toBlockedFeatures(row.siteFeatureRules)],
  }
}
