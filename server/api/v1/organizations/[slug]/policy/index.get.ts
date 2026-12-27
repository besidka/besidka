import type { OrganizationPolicyPayload } from '#shared/types/organization-policy.d'
import { defineEventHandler } from 'nuxt/server'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'
import { readOrganizationPolicy } from '~~/server/utils/organizations/policy-store'

/** Which features and models members can use, for owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationPolicyPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    return await readOrganizationPolicy(useDb(), organization.id)
  },
)
