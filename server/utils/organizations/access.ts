import type { FeatureEvaluationContext } from '~~/server/utils/features/provider'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { OrganizationRole } from '#shared/utils/organizations'
import { and, count, eq, inArray, isNotNull } from 'drizzle-orm'
import {
  DEFAULT_ORGANIZATION_SEATS,
  ORGANIZATIONS_CREATE_FLAG,
  ORGANIZATIONS_FLAG,
  isOrganizationManagerRole,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  isFeatureActive,
  loadUserFeatureState,
  readFeatureRules,
} from '~~/server/utils/features/evaluate'

type DbClient = ReturnType<typeof useDb>

export interface OrganizationAccess {
  canUse: boolean
  canCreate: boolean
  isTwoFactorMissing: boolean
  isStepUpRequired: boolean
  /** The address that invitations are matched with, null until verified. */
  verifiedEmail: string | null
}

/**
 * What the site admin allows this person to do with organizations, read from
 * the database on every request, so a change counts at once. Owners and
 * admins need two-factor authentication under the same rule as site admins,
 * so it is skipped in dev and CI only.
 */
export async function loadOrganizationAccess(
  db: DbClient,
  userId: number,
): Promise<OrganizationAccess> {
  const config = getFeatureEvaluationConfig()
  const [rules, userState] = await Promise.all([
    readFeatureRules(db),
    loadUserFeatureState(db, userId),
  ])
  const context: FeatureEvaluationContext = { rules, userState, config }

  async function isActive(flag: FeatureKey): Promise<boolean> {
    const resolution = await evaluateFeature(flag, context)

    return isFeatureActive(flag, resolution, userState, null)
  }

  const canUse = await isActive(ORGANIZATIONS_FLAG)

  return {
    canUse,
    canCreate: canUse && await isActive(ORGANIZATIONS_CREATE_FLAG),
    isTwoFactorMissing: config.requireAdminTwoFactor
      && userState?.twoFactorEnabled !== true,
    isStepUpRequired: config.requireAdminTwoFactor,
    verifiedEmail: userState?.emailVerified
      ? userState.email?.toLowerCase() ?? null
      : null,
  }
}

export function getOrganizationSeats(
  organization: { seats?: number | null },
): number {
  return organization.seats ?? DEFAULT_ORGANIZATION_SEATS
}

export async function countFreeOrganizationSeats(
  db: DbClient,
  organization: { id: string | number, seats?: number | null },
): Promise<number> {
  const [row] = await db
    .select({ members: count() })
    .from(schema.organizationMembers)
    .where(eq(
      schema.organizationMembers.organizationId,
      Number(organization.id),
    ))

  return Math.max(0, getOrganizationSeats(organization) - (row?.members ?? 0))
}

export async function getOrganizationRole(
  db: DbClient,
  userId: number,
  organizationId: number,
): Promise<OrganizationRole | null> {
  const [member] = await db
    .select({ role: schema.organizationMembers.role })
    .from(schema.organizationMembers)
    .where(and(
      eq(schema.organizationMembers.organizationId, organizationId),
      eq(schema.organizationMembers.userId, userId),
    ))
    .limit(1)

  return member?.role ?? null
}

/**
 * True for a member of an organization that the site admin suspended. Such
 * an organization keeps its members and data, but only the ways out work.
 */
export async function isMemberOfSuspendedOrganization(
  db: DbClient,
  userId: number,
  organizationId: number,
): Promise<boolean> {
  const [organization] = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizationMembers)
    .innerJoin(schema.organizations, eq(
      schema.organizations.id,
      schema.organizationMembers.organizationId,
    ))
    .where(and(
      eq(schema.organizationMembers.organizationId, organizationId),
      eq(schema.organizationMembers.userId, userId),
      isNotNull(schema.organizations.suspendedAt),
    ))
    .limit(1)

  return organization !== undefined
}

export async function isOrganizationManager(
  db: DbClient,
  userId: number,
  organizationId: number,
): Promise<boolean> {
  const role = await getOrganizationRole(db, userId, organizationId)

  return role !== null && isOrganizationManagerRole(role)
}

export async function isAnyOrganizationMember(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const [member] = await db
    .select({ id: schema.organizationMembers.id })
    .from(schema.organizationMembers)
    .where(eq(schema.organizationMembers.userId, userId))
    .limit(1)

  return member !== undefined
}

/** An owner invites anyone, an admin anyone except an owner. */
export function isInviterRoleEnough(
  inviterRole: string,
  invitedRole: string,
): boolean {
  return invitedRole === 'owner'
    ? inviterRole === 'owner'
    : isOrganizationManagerRole(inviterRole)
}

export interface InvitationJoinState {
  isInviterAllowed: boolean
  isAlreadyMember: boolean
  isSuspended: boolean
}

/**
 * An invitation is only as good as the person who sent it. Without this
 * check an admin could invite a second address, be removed, and come back
 * through the invitation.
 */
export async function readInvitationJoinState(
  db: DbClient,
  invitation: {
    organizationId: string | number
    inviterId: string | number
    role: string
  },
  userId: number,
): Promise<InvitationJoinState> {
  const inviterId = Number(invitation.inviterId)
  const members = await db
    .select({
      userId: schema.organizationMembers.userId,
      role: schema.organizationMembers.role,
      suspendedAt: schema.organizations.suspendedAt,
    })
    .from(schema.organizationMembers)
    .innerJoin(schema.organizations, eq(
      schema.organizations.id,
      schema.organizationMembers.organizationId,
    ))
    .where(and(
      eq(
        schema.organizationMembers.organizationId,
        Number(invitation.organizationId),
      ),
      inArray(schema.organizationMembers.userId, [inviterId, userId]),
    ))
  const inviterRole = members.find((member) => {
    return member.userId === inviterId
  })?.role

  return {
    isInviterAllowed: isInviterRoleEnough(inviterRole ?? '', invitation.role),
    isAlreadyMember: members.some(member => member.userId === userId),
    isSuspended: members.some(member => member.suspendedAt !== null),
  }
}

export async function cancelOpenInvitations(
  db: DbClient,
  organizationId: number,
  email: string,
): Promise<void> {
  await db
    .update(schema.organizationInvitations)
    .set({ status: 'canceled' })
    .where(and(
      eq(schema.organizationInvitations.organizationId, organizationId),
      eq(schema.organizationInvitations.email, email.toLowerCase()),
      eq(schema.organizationInvitations.status, 'pending'),
    ))
}
