import type { OrganizationConnectorsPayload } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import {
  isFeatureGroupOff,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  readOrganizationConnectors,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'

/** The connectors that members can use, for owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorsPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    const [connectors, policy] = await Promise.all([
      readOrganizationConnectors(useDb(), organization.id),
      useOrganizationPolicy(event, organization.id),
    ])

    return {
      ...connectors,
      areConnectorsOff: isFeatureGroupOff(policy, 'connectors'),
    }
  },
)
