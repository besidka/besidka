import type { OrganizationLimitHistoryPayload } from '#shared/types/organization-usage.d'
import { defineEventHandler } from 'nuxt/server'
import { openOrganizationUsage } from '~~/server/utils/organizations/usage-request'
import { listOrganizationLimitEvents } from '~~/server/utils/organizations/usage-store'

/** The last changes of the monthly limits: who, whose, how much and when. */
export default defineEventHandler(
  async (event): Promise<OrganizationLimitHistoryPayload> => {
    const { organization } = await openOrganizationUsage(event)

    return {
      events: await listOrganizationLimitEvents(useDb(), organization.id),
    }
  },
)
