import type { OrganizationConnectorPeoplePayload } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import {
  openOrganizationConnector,
} from '~~/server/utils/organizations/connector-request'
import {
  listOrganizationConnectorPeople,
} from '~~/server/utils/organizations/connector-store'

/** The chosen people. Names and addresses, for owners and admins only. */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorPeoplePayload> => {
    const { connector } = await openOrganizationConnector(event)

    return {
      people: await listOrganizationConnectorPeople(useDb(), connector),
    }
  },
)
