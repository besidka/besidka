import {
  anonymizeOrganizationPolicyEvents,
  deletePolicyEventsOfOrganization,
} from '~~/server/utils/organizations/policy-store'
import { deleteCompanySignInOfOrganization } from '~~/server/utils/organizations/sso-store'
import {
  deleteConnectorsOfOrganization,
  forgetPersonInConnectors,
} from '~~/server/utils/organizations/connector-store'
import { deleteJoinDataOfOrganization } from '~~/server/utils/organizations/domains'
import { deleteJoinRequestsOfUser } from '~~/server/utils/organizations/join'
import {
  anonymizeTelemetryEvents,
  deleteTelemetryOfOrganization,
} from '~~/server/utils/organizations/telemetry/store'
import type { SQL } from 'drizzle-orm'
import { and, eq, inArray, ne, notExists, notInArray, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import * as schema from '~~/server/db/schema'
import {
  anonymizeOrganizationKeyEvents,
  deleteKeysOfOrganization,
} from '~~/server/utils/keys/organization-store'
import {
  anonymizeKeyUsage,
  deleteUsageOfOrganization,
} from '~~/server/utils/keys/usage'
import {
  createSoleOwnerError,
  isLastOwnerViolation,
} from '~~/server/utils/organizations/last-owner'
import {
  deleteOrganizationLogos,
} from '~~/server/utils/organizations/logo-objects'

type DbClient = ReturnType<typeof useDb>

const DELETED_SENDER_ID = 0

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
    .innerJoin(
      schema.organizations,
      eq(schema.organizations.id, schema.organizationMembers.organizationId),
    )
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
 * invitation that the person sent or received. The counts of invitation
 * emails stay for their day without the person, so a new account does not
 * reset the limit of an address. The requests to join go too, and with them
 * the note that an organization declined or removed the person. The key history
 * of an organization, the one of its connectors and what its keys cost stay,
 * without the person's id.
 *
 * Somebody may have joined, or the other owner may have left, since
 * `isOnlyOwnerOfSharedOrganization` looked. Then the database refuses the
 * membership and the deletion stops with the same answer. The shared
 * organizations go first, so a refusal there leaves everything as it was.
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
  const {
    organizationInvitationEmails,
    organizationInvitations,
    organizationMembers,
    organizations,
  } = schema
  const others = alias(organizationMembers, 'others')

  async function deleteMemberships(filter?: SQL): Promise<number> {
    try {
      const rows = await db
        .delete(organizationMembers)
        .where(and(eq(organizationMembers.userId, userId), filter))
        .returning({ id: organizationMembers.id })

      return rows.length
    } catch (exception) {
      throw isLastOwnerViolation(exception)
        ? createSoleOwnerError()
        : exception
    }
  }

  const sharedMemberships = await deleteMemberships(
    notInArray(organizationMembers.organizationId, withoutOtherMembers),
  )
  const deletedOrganizations = await db
    .delete(organizations)
    .where(and(
      inArray(organizations.id, withoutOtherMembers),
      notExists(
        db.select({ id: others.id }).from(others).where(and(
          eq(others.organizationId, organizations.id),
          ne(others.userId, userId),
        )),
      ),
    ))
    .returning({ id: organizations.id })

  for (const { id } of deletedOrganizations) {
    await db.batch([
      ...deleteKeysOfOrganization(db, id),
      deletePolicyEventsOfOrganization(db, id),
      deleteUsageOfOrganization(db, id),
      ...deleteJoinDataOfOrganization(db, id),
      ...deleteCompanySignInOfOrganization(db, id),
      ...deleteConnectorsOfOrganization(db, id),
      ...deleteTelemetryOfOrganization(db, id),
    ])
    await deleteOrganizationLogos(id)
  }

  const ownMemberships = await deleteMemberships()
  const invitations = await db
    .delete(organizationInvitations)
    .where(or(
      eq(organizationInvitations.inviterId, userId),
      user
        ? eq(organizationInvitations.email, user.email.toLowerCase())
        : undefined,
      inArray(
        organizationInvitations.organizationId,
        deletedOrganizations.map(({ id }) => id),
      ),
    ))
    .returning({ id: organizationInvitations.id })

  await db
    .update(organizationInvitationEmails)
    .set({ senderId: DELETED_SENDER_ID })
    .where(eq(organizationInvitationEmails.senderId, userId))
  await anonymizeOrganizationKeyEvents(db, userId)
  await anonymizeOrganizationPolicyEvents(db, userId)
  await anonymizeKeyUsage(db, userId)
  await anonymizeTelemetryEvents(db, userId)
  await deleteJoinRequestsOfUser(db, userId)
  await forgetPersonInConnectors(db, userId)

  return {
    organizationsDeleted: deletedOrganizations.length,
    organizationMembershipsDeleted: sharedMemberships + ownMemberships,
    organizationInvitationsDeleted: invitations.length,
  }
}
