import type {
  OrganizationInvitationItem,
  OrganizationInvitationState,
  OrganizationMembersPayload,
  OrganizationSeatsUsage,
  OrganizationSummary,
  ReceivedOrganizationInvitation,
} from '#shared/types/organizations.d'
import type { ForcedColorMode } from '#shared/utils/color-themes'
import type { OrganizationRole } from '#shared/utils/organizations'
import { and, asc, count, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import {
  ORGANIZATION_MEMBERS_PAGE_SIZE,
  buildOrganizationLogoPath,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  getOrganizationRole,
  getOrganizationSeats,
  isInviterRoleEnough,
} from '~~/server/utils/organizations/access'
import { findJoinableOrganization } from '~~/server/utils/organizations/join'

type DbClient = ReturnType<typeof useDb>

const {
  organizationInvitations,
  organizationMembers,
  organizations,
  users,
} = schema

export interface OrganizationMembership {
  id: number
  name: string
  slug: string
  logo: string | null
  seats: number | null
  role: OrganizationRole
  featureRules: unknown
  allowedModels: unknown
  providerRules: unknown
  highestModelPrice: unknown
  allowsMemberKeys: boolean | null
  allowsSiteKeys: boolean | null
  siteFeatureRules: unknown
  suspendedAt: Date | null
  colorTheme: unknown
  memberColorsOff: boolean | null
  colorMode: ForcedColorMode | null
}

function buildLogoUrl(slug: string, logo: string | null): string | null {
  return logo ? buildOrganizationLogoPath(slug, logo) : null
}

export function toOrganizationSummary(
  membership: OrganizationMembership,
): OrganizationSummary {
  return {
    id: String(membership.id),
    name: membership.name,
    slug: membership.slug,
    logoUrl: buildLogoUrl(membership.slug, membership.logo),
    role: membership.role,
    isSuspended: membership.suspendedAt !== null,
  }
}

function selectMemberships(db: DbClient) {
  return db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      logo: organizations.logo,
      seats: organizations.seats,
      role: organizationMembers.role,
      featureRules: organizations.featureRules,
      allowedModels: organizations.allowedModels,
      providerRules: organizations.providerRules,
      highestModelPrice: organizations.highestModelPrice,
      allowsMemberKeys: organizations.allowsMemberKeys,
      allowsSiteKeys: organizations.allowsSiteKeys,
      siteFeatureRules: organizations.siteFeatureRules,
      suspendedAt: organizations.suspendedAt,
      colorTheme: organizations.colorTheme,
      memberColorsOff: organizations.memberColorsOff,
      colorMode: organizations.colorMode,
    })
    .from(organizationMembers)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationMembers.organizationId),
    )
}

export async function listOrganizationMemberships(
  db: DbClient,
  userId: number,
): Promise<OrganizationMembership[]> {
  return await selectMemberships(db)
    .where(eq(organizationMembers.userId, userId))
    .orderBy(asc(organizations.name), asc(organizations.id))
}

export async function findOrganizationMembership(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<OrganizationMembership | null> {
  const [membership] = await selectMemberships(db)
    .where(and(
      eq(organizationMembers.userId, userId),
      eq(organizations.slug, slug),
    ))
    .limit(1)

  return membership ?? null
}

/**
 * The invitations that this address can accept now: open, not expired, from
 * somebody who may still invite people with that role, to an organization
 * that is not suspended.
 */
export async function listReceivedInvitations(
  db: DbClient,
  email: string,
  invitationId?: number,
): Promise<ReceivedOrganizationInvitation[]> {
  const rows = await db
    .select({
      id: organizationInvitations.id,
      role: organizationInvitations.role,
      expiresAt: organizationInvitations.expiresAt,
      organizationId: organizations.id,
      organizationName: organizations.name,
      slug: organizations.slug,
      logo: organizations.logo,
      inviterRole: organizationMembers.role,
      inviterName: users.name,
      inviterEmail: users.email,
    })
    .from(organizationInvitations)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationInvitations.organizationId),
    )
    .innerJoin(organizationMembers, and(
      eq(
        organizationMembers.organizationId,
        organizationInvitations.organizationId,
      ),
      eq(organizationMembers.userId, organizationInvitations.inviterId),
    ))
    .innerJoin(users, eq(users.id, organizationInvitations.inviterId))
    .where(and(
      eq(organizationInvitations.email, email),
      eq(organizationInvitations.status, 'pending'),
      gt(organizationInvitations.expiresAt, new Date()),
      isNull(organizations.suspendedAt),
      invitationId === undefined
        ? undefined
        : eq(organizationInvitations.id, invitationId),
    ))
    .orderBy(desc(organizationInvitations.id))

  return rows
    .filter(row => isInviterRoleEnough(row.inviterRole, row.role))
    .map((row) => {
      return {
        id: String(row.id),
        organizationId: String(row.organizationId),
        organizationName: row.organizationName,
        logoUrl: buildLogoUrl(row.slug, row.logo),
        role: row.role,
        inviterName: row.inviterName,
        inviterEmail: row.inviterEmail,
        expiresAt: row.expiresAt.toISOString(),
      }
    })
}

export async function readOrganizationSeatsUsage(
  db: DbClient,
  organization: { id: number, seats: number | null },
): Promise<OrganizationSeatsUsage> {
  const [[members], [invitations]] = await db.batch([
    db
      .select({ total: count() })
      .from(organizationMembers)
      .where(eq(organizationMembers.organizationId, organization.id)),
    db
      .select({ total: count() })
      .from(organizationInvitations)
      .where(and(
        eq(organizationInvitations.organizationId, organization.id),
        eq(organizationInvitations.status, 'pending'),
        gt(organizationInvitations.expiresAt, new Date()),
      )),
  ])
  const total = getOrganizationSeats(organization)
  const usage = {
    total,
    members: members?.total ?? 0,
    openInvitations: invitations?.total ?? 0,
  }

  return {
    ...usage,
    left: Math.max(0, total - usage.members - usage.openInvitations),
  }
}

export async function listOrganizationMembers(
  db: DbClient,
  input: { organizationId: number, userId: number, page: number },
): Promise<OrganizationMembersPayload> {
  const filter = eq(organizationMembers.organizationId, input.organizationId)
  const [rows, [totals]] = await db.batch([
    db
      .select({
        id: organizationMembers.id,
        userId: organizationMembers.userId,
        role: organizationMembers.role,
        joinedAt: organizationMembers.createdAt,
        name: users.name,
        email: users.email,
      })
      .from(organizationMembers)
      .innerJoin(users, eq(users.id, organizationMembers.userId))
      .where(filter)
      .orderBy(
        sql`case ${organizationMembers.role}
          when 'owner' then 0 when 'admin' then 1 else 2 end`,
        sql`${users.name} collate nocase`,
        asc(organizationMembers.id),
      )
      .limit(ORGANIZATION_MEMBERS_PAGE_SIZE)
      .offset((input.page - 1) * ORGANIZATION_MEMBERS_PAGE_SIZE),
    db.select({ total: count() }).from(organizationMembers).where(filter),
  ])

  return {
    members: rows.map(({ id, userId, joinedAt, ...row }) => {
      return {
        ...row,
        id: String(id),
        joinedAt: joinedAt.toISOString(),
        isYou: userId === input.userId,
      }
    }),
    page: input.page,
    pageSize: ORGANIZATION_MEMBERS_PAGE_SIZE,
    total: totals?.total ?? 0,
  }
}

function readInvitationState(
  invitation: { role: OrganizationRole, expiresAt: Date },
  inviterRole: OrganizationRole | null,
): OrganizationInvitationState {
  if (invitation.expiresAt <= new Date()) {
    return 'expired'
  }

  return inviterRole && isInviterRoleEnough(inviterRole, invitation.role)
    ? 'open'
    : 'blocked'
}

/**
 * The invitations that nobody has answered yet. An admin sees no invitation
 * of an owner, the same as from the endpoint of the plugin.
 */
export async function listSentInvitations(
  db: DbClient,
  input: { organizationId: number, role: OrganizationRole },
): Promise<OrganizationInvitationItem[]> {
  const rows = await db
    .select({
      id: organizationInvitations.id,
      email: organizationInvitations.email,
      role: organizationInvitations.role,
      expiresAt: organizationInvitations.expiresAt,
      inviterName: users.name,
      inviterRole: organizationMembers.role,
    })
    .from(organizationInvitations)
    .leftJoin(users, eq(users.id, organizationInvitations.inviterId))
    .leftJoin(organizationMembers, and(
      eq(
        organizationMembers.organizationId,
        organizationInvitations.organizationId,
      ),
      eq(organizationMembers.userId, organizationInvitations.inviterId),
    ))
    .where(and(
      eq(organizationInvitations.organizationId, input.organizationId),
      eq(organizationInvitations.status, 'pending'),
      input.role === 'owner'
        ? undefined
        : ne(organizationInvitations.role, 'owner'),
    ))
    .orderBy(desc(organizationInvitations.id))
    .limit(200)

  return rows.map((row) => {
    return {
      id: String(row.id),
      email: row.email,
      role: row.role,
      state: readInvitationState(row, row.inviterRole),
      inviterName: row.inviterName,
      expiresAt: row.expiresAt.toISOString(),
    }
  })
}

/**
 * The organization of a logo that this person may see: a member may, and so
 * may somebody with an invitation that they can still accept, or whose work
 * email opens the organization.
 */
export async function findOrganizationOfLogo(
  db: DbClient,
  viewer: { userId: number, verifiedEmail: string | null },
  logo: { slug: string, name: string },
): Promise<number | null> {
  const [organization] = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(
      eq(organizations.slug, logo.slug),
      eq(organizations.logo, logo.name),
    ))
    .limit(1)

  if (!organization) {
    return null
  }

  if (await getOrganizationRole(db, viewer.userId, organization.id)) {
    return organization.id
  }

  if (!viewer.verifiedEmail) {
    return null
  }

  const logoUrl = buildOrganizationLogoPath(logo.slug, logo.name)
  const invitations = await listReceivedInvitations(db, viewer.verifiedEmail)

  if (invitations.some(invitation => invitation.logoUrl === logoUrl)) {
    return organization.id
  }

  const joinable = await findJoinableOrganization(db, {
    userId: viewer.userId,
    email: viewer.verifiedEmail,
  })

  return joinable?.logoUrl === logoUrl ? organization.id : null
}
