import type { OrganizationConnectorHistoryPayload } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import {
  listOrganizationConnectorEvents,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'

/** The last changes of the connectors: who, what and when. */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorHistoryPayload> => {
    const { organization } = await openOrganizationPolicy(event)

    return {
      events: await listOrganizationConnectorEvents(useDb(), organization.id),
    }
  },
)
