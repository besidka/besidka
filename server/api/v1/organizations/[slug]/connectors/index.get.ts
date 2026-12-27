import type { OrganizationConnectorsPayload } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import {
  readOrganizationConnectors,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'

/** The connectors that members can use, for owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorsPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    return await readOrganizationConnectors(useDb(), organization.id)
  },
)
