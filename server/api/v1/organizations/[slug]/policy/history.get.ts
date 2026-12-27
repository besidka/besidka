import type { OrganizationPolicyHistoryPayload } from '#shared/types/organization-policy.d'
import { defineEventHandler } from 'nuxt/server'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'
import { listOrganizationPolicyEvents } from '~~/server/utils/organizations/policy-store'

/** The last changes of the features and models: who, what and when. */
export default defineEventHandler(
  async (event): Promise<OrganizationPolicyHistoryPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    return {
      events: await listOrganizationPolicyEvents(useDb(), organization.id),
    }
  },
)
