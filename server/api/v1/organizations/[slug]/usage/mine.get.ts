import type { OrganizationOwnUsagePayload } from '#shared/types/organization-usage.d'
import { defineEventHandler } from 'nuxt/server'
import { openOwnOrganizationUsage } from '~~/server/utils/organizations/usage-request'
import { loadOwnOrganizationUsage } from '~~/server/utils/organizations/usage-store'

/** What a member has cost this month, and the limit that counts for them. */
export default defineEventHandler(
  async (event): Promise<OrganizationOwnUsagePayload> => {
    const { organization, userId } = await openOwnOrganizationUsage(event)

    return await loadOwnOrganizationUsage(useDb(), organization.id, userId)
  },
)
