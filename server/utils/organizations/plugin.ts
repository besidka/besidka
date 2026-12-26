import type { FeatureKv } from '~~/server/utils/features/evaluate'
import { APIError } from 'better-auth/api'
import { organization } from 'better-auth/plugins'
import { ORGANIZATION_INVITATION_TTL_SECONDS } from '#shared/utils/organizations'
import {
  countFreeOrganizationSeats,
  getOrganizationSeats,
  loadOrganizationAccess,
  readInvitationJoinState,
} from '~~/server/utils/organizations/access'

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
  kv: FeatureKv,
) {
  return organization({
    creatorRole: 'owner',
    async allowUserToCreateOrganization(user) {
      return (await loadOrganizationAccess(db, kv, Number(user.id))).canCreate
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
    organizationHooks: {
      async beforeAcceptInvitation({ invitation, user }) {
        const state = await readInvitationJoinState(
          db,
          invitation,
          Number(user.id),
        )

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
}
