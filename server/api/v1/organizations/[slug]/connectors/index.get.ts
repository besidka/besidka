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
import {
  listConnectorRequests,
} from '~~/server/utils/organizations/requested-connectors'

/** The connectors and what members ask for, for owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorsPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    const db = useDb()
    const [connectors, requests, policy] = await Promise.all([
      readOrganizationConnectors(db, organization.id),
      listConnectorRequests(db, organization.id),
      useOrganizationPolicy(event, organization.id),
    ])

    return {
      ...connectors,
      requests,
      areConnectorsOff: isFeatureGroupOff(policy, 'connectors'),
    }
  },
)
