import type {
  OrganizationInvitationsPayload,
} from '#shared/types/organizations.d'
import { defineEventHandler } from 'nuxt/server'
import { listSentInvitations } from '~~/server/utils/organizations/queries'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

export default defineEventHandler(
  async (event): Promise<OrganizationInvitationsPayload> => {
    const { organization } = await requireOrganizationManager(event)

    return {
      invitations: await listSentInvitations(useDb(), {
        organizationId: organization.id,
        role: organization.role,
      }),
    }
  },
)
