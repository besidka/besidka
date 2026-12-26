import { and, eq, inArray, ne, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export interface UserOrganizationPurge {
  organizationsDeleted: number
  organizationMembershipsDeleted: number
  organizationInvitationsDeleted: number
}

interface SoleOwnedOrganizations {
  withOtherMembers: number[]
  withoutOtherMembers: number[]
}

async function findSoleOwnedOrganizations(
  db: DbClient,
  userId: number,
): Promise<SoleOwnedOrganizations> {
  const owned = await db
    .select({ organizationId: schema.organizationMembers.organizationId })
    .from(schema.organizationMembers)
    .where(and(
      eq(schema.organizationMembers.userId, userId),
      eq(schema.organizationMembers.role, 'owner'),
    ))
  const result: SoleOwnedOrganizations = {
    withOtherMembers: [],
    withoutOtherMembers: [],
  }

  for (const { organizationId } of owned) {
    const others = await db
      .select({ role: schema.organizationMembers.role })
      .from(schema.organizationMembers)
      .where(and(
        eq(schema.organizationMembers.organizationId, organizationId),
        ne(schema.organizationMembers.userId, userId),
      ))

    if (others.length === 0) {
      result.withoutOtherMembers.push(organizationId)
    } else if (!others.some(other => other.role === 'owner')) {
      result.withOtherMembers.push(organizationId)
    }
  }

  return result
}

/**
 * True when deleting this account would leave other people in an
 * organization that nobody owns.
 */
export async function isOnlyOwnerOfSharedOrganization(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  return (await findSoleOwnedOrganizations(db, userId))
    .withOtherMembers.length > 0
}

/**
 * Removes a person from every organization before the account goes: the
 * memberships, the organizations that have no other member, and every
 * invitation that the person sent or received.
 */
export async function purgeUserOrganizations(
  db: DbClient,
  userId: number,
): Promise<UserOrganizationPurge> {
  const { withoutOtherMembers } = await findSoleOwnedOrganizations(db, userId)
  const [user] = await db
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)
  const { organizationInvitations, organizationMembers, organizations } = schema
  const invitations = await db
    .delete(organizationInvitations)
    .where(or(
      eq(organizationInvitations.inviterId, userId),
      user
        ? eq(organizationInvitations.email, user.email.toLowerCase())
        : undefined,
      inArray(organizationInvitations.organizationId, withoutOtherMembers),
    ))
    .returning({ id: organizationInvitations.id })
  const deletedOrganizations = await db
    .delete(organizations)
    .where(inArray(organizations.id, withoutOtherMembers))
    .returning({ id: organizations.id })
  const memberships = await db
    .delete(organizationMembers)
    .where(eq(organizationMembers.userId, userId))
    .returning({ id: organizationMembers.id })

  return {
    organizationsDeleted: deletedOrganizations.length,
    organizationMembershipsDeleted: memberships.length,
    organizationInvitationsDeleted: invitations.length,
  }
}
