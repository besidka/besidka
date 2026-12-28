import { deleteUsageOfOrganization } from '~~/server/utils/keys/usage'
import { deletePolicyEventsOfOrganization } from '~~/server/utils/organizations/policy-store'
import {
  deleteCompanyLinksOfMember,
  deleteCompanySignInOfOrganization,
} from '~~/server/utils/organizations/sso-store'
import {
  deleteConnectorsOfOrganization,
} from '~~/server/utils/organizations/connector-store'
import {
  deleteStrandedGateways,
} from '~~/server/utils/organizations/connector-gateway'
import { deleteJoinDataOfOrganization } from '~~/server/utils/organizations/domains'
import {
  closeWayBack,
  deleteJoinRequest,
} from '~~/server/utils/organizations/join'
import type {
  OrganizationWorkOwner,
} from '~~/server/utils/organizations/end-work'
import {
  deleteTelemetryOfOrganization,
} from '~~/server/utils/organizations/telemetry/store'
import { APIError } from 'better-auth/api'
import { organization } from 'better-auth/plugins'
import { eq } from 'drizzle-orm'
import {
  ORGANIZATION_INVITATION_TTL_SECONDS,
  ORGANIZATION_SUSPENDED_CODE,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import {
  cancelOpenInvitations,
  countFreeOrganizationSeats,
  getOrganizationRole,
  getOrganizationSeats,
  loadOrganizationAccess,
  readInvitationJoinState,
} from '~~/server/utils/organizations/access'
import {
  deleteKeysOfOrganization,
} from '~~/server/utils/keys/organization-store'
import {
  deliverInvitationEmail,
} from '~~/server/utils/organizations/invitation-email'
import { withLastOwnerAnswer } from '~~/server/utils/organizations/last-owner'
import {
  deleteOrganizationLogos,
} from '~~/server/utils/organizations/logo-objects'

interface OrganizationWithSeats {
  id: string
  seats?: number | null
}

/**
 * The organization plugin of Better Auth with Besidka's rules (BES-759).
 * `server/utils/organizations/guard.ts` runs before every endpoint of it and
 * decides which ones exist and who may call them.
 */
export function createOrganizationPlugin(
  db: ReturnType<typeof useDb>,
  resolveOrigin: (request?: Request) => string,
  endWork: (owner: OrganizationWorkOwner) => Promise<void>,
) {
  const plugin = organization({
    creatorRole: 'owner',
    async allowUserToCreateOrganization(user) {
      return (await loadOrganizationAccess(db, Number(user.id))).canCreate
    },
    membershipLimit(_user, target) {
      return getOrganizationSeats(target as OrganizationWithSeats)
    },
    // Open invitations take a seat, so nobody gets an invitation that they
    // cannot accept.
    invitationLimit({ organization: target }) {
      return countFreeOrganizationSeats(db, target as OrganizationWithSeats)
    },
    invitationExpiresIn: ORGANIZATION_INVITATION_TTL_SECONDS,
    requireEmailVerificationOnInvitation: true,
    // The plugin answers with this same `invitation` object and swallows
    // every error of this function, so the result is written onto it.
    async sendInvitationEmail(
      { invitation, organization: target, inviter },
      request,
    ) {
      Object.assign(invitation, await deliverInvitationEmail(db, {
        invitation,
        organizationName: target.name,
        inviter: inviter.user,
        origin: resolveOrigin(request),
      }))
    },
    organizationHooks: {
      // Only an expired one can still be there. The new row replaces it.
      async beforeCreateInvitation({ invitation, organization: target }) {
        await cancelOpenInvitations(db, Number(target.id), invitation.email)
      },
      async beforeAcceptInvitation({ invitation, user }) {
        const state = await readInvitationJoinState(
          db,
          invitation,
          Number(user.id),
        )

        if (state.isSuspended) {
          throw new APIError('FORBIDDEN', {
            message: 'The site admin suspended this organization',
            code: ORGANIZATION_SUSPENDED_CODE,
          })
        }

        if (!state.isInviterAllowed) {
          throw new APIError('FORBIDDEN', {
            message: 'The person who invited you can no longer invite people '
              + 'to this organization. Ask for a new invitation.',
            code: 'INVITATION_NO_LONGER_VALID',
          })
        }

        if (state.isAlreadyMember) {
          throw new APIError('CONFLICT', {
            message: 'You are already a member of this organization',
            code: 'USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION',
          })
        }
      },
      async afterAcceptInvitation({ user, organization: target }) {
        await deleteJoinRequest(db, Number(target.id), Number(user.id))
      },
      // The plugin finds the invitation by its serial id alone, whatever its
      // status, and lets an admin cancel the invitation of an owner.
      async beforeCancelInvitation({ invitation, cancelledBy }) {
        const role = await getOrganizationRole(
          db,
          Number(cancelledBy.id),
          Number(invitation.organizationId),
        )

        if (invitation.role === 'owner' && role !== 'owner') {
          throw new APIError('FORBIDDEN', {
            message: 'Only an owner can cancel the invitation of an owner',
            code: 'YOU_ARE_NOT_ALLOWED_TO_CANCEL_THIS_INVITATION',
          })
        }

        if (invitation.status !== 'pending') {
          throw new APIError('BAD_REQUEST', {
            message: 'This invitation is not open any more',
            code: 'INVITATION_NOT_FOUND',
          })
        }
      },
      // A removed person must not come back through the domain of their
      // address (BES-766). The company must not sign in as a person who is no
      // longer in it (BES-767).
      async beforeRemoveMember({ user, organization: target }) {
        await closeWayBack(db, Number(target.id), Number(user.id))
        await deleteCompanyLinksOfMember(
          db,
          Number(target.id),
          Number(user.id),
        )
      },
      // Nor through an invitation that is
      // still open, such as one left behind by a failed answer.
      async afterRemoveMember({ user, organization: target }) {
        const organizationId = Number(target.id)

        await cancelOpenInvitations(db, organizationId, user.email)
        await endWork({ organizationId, userId: Number(user.id) })
      },
      // The organization goes first. The database keeps the last owner of an
      // organization that exists, so the plugin could not empty it otherwise.
      // The memberships go in the same step: one that stayed behind would
      // keep the chats of the deleted organization open (BES-761).
      async beforeDeleteOrganization({ organization: target }) {
        const organizationId = Number(target.id)

        await endWork({ organizationId })
        await db.batch([
          db.delete(schema.organizations)
            .where(eq(schema.organizations.id, organizationId)),
          db.delete(schema.organizationMembers).where(eq(
            schema.organizationMembers.organizationId,
            organizationId,
          )),
          ...deleteKeysOfOrganization(db, organizationId),
          deletePolicyEventsOfOrganization(db, organizationId),
          deleteUsageOfOrganization(db, organizationId),
          ...deleteJoinDataOfOrganization(db, organizationId),
          ...deleteCompanySignInOfOrganization(db, organizationId),
          ...deleteConnectorsOfOrganization(db, organizationId),
          ...deleteTelemetryOfOrganization(db, organizationId),
        ])
        await deleteStrandedGateways(db, organizationId)
        await deleteOrganizationLogos(organizationId)
      },
    },
    schema: {
      organization: {
        additionalFields: {
          seats: { type: 'number', required: false, input: false },
        },
      },
      member: { modelName: 'organizationMember' },
      invitation: { modelName: 'organizationInvitation' },
    },
  })
  const { endpoints } = plugin

  endpoints.leaveOrganization = withLastOwnerAnswer(endpoints.leaveOrganization)
  endpoints.removeMember = withLastOwnerAnswer(endpoints.removeMember)
  endpoints.updateMemberRole = withLastOwnerAnswer(endpoints.updateMemberRole)

  return plugin
}
