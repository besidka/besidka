import type { OrganizationsPayload } from '#shared/types/organizations.d'
import { defineEventHandler } from 'nuxt/server'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import { findJoinableOrganization } from '~~/server/utils/organizations/join'
import {
  listOrganizationMemberships,
  listReceivedInvitations,
  toOrganizationSummary,
} from '~~/server/utils/organizations/queries'
import {
  requireOrganizationRequester,
} from '~~/server/utils/organizations/request'

/**
 * The organizations of the signed-in user, the invitations to them, and the
 * organization that their work email opens. An invitation goes first, because
 * it can carry a higher role.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationsPayload> => {
    const { userId, access } = await requireOrganizationRequester(event)
    const db = useDb()
    const memberships = await listOrganizationMemberships(db, userId)

    if (!access.canUse && memberships.length === 0) {
      throw createFeatureUnavailableError()
    }

    const email = access.canUse ? access.verifiedEmail : null
    const invitations = email ? await listReceivedInvitations(db, email) : []
    const joinable = email
      ? await findJoinableOrganization(db, { userId, email })
      : null
    const isInvited = invitations.some((invitation) => {
      return invitation.organizationId === joinable?.organizationId
    })

    return {
      organizations: memberships.map(toOrganizationSummary),
      invitations,
      joinable: isInvited ? null : joinable,
      canUse: access.canUse,
      canCreate: access.canCreate,
      isTwoFactorMissing: access.isTwoFactorMissing,
    }
  },
)
