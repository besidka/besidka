import type { OrganizationsPayload } from '#shared/types/organizations.d'
import { defineEventHandler } from 'nuxt/server'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import {
  listOrganizationMemberships,
  listReceivedInvitations,
  toOrganizationSummary,
} from '~~/server/utils/organizations/queries'
import {
  requireOrganizationRequester,
} from '~~/server/utils/organizations/request'

/** The organizations of the signed-in user and the invitations to them. */
export default defineEventHandler(
  async (event): Promise<OrganizationsPayload> => {
    const { userId, access } = await requireOrganizationRequester(event)
    const db = useDb()
    const memberships = await listOrganizationMemberships(db, userId)

    if (!access.canUse && memberships.length === 0) {
      throw createFeatureUnavailableError()
    }

    return {
      organizations: memberships.map(toOrganizationSummary),
      invitations: access.canUse && access.verifiedEmail
        ? await listReceivedInvitations(db, access.verifiedEmail)
        : [],
      canUse: access.canUse,
      canCreate: access.canCreate,
      isTwoFactorMissing: access.isTwoFactorMissing,
    }
  },
)
