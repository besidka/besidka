import { defineEventHandler } from 'nuxt/server'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  deleteOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'

/**
 * Deletes a connector from the list with its people and the rules of its
 * tools. The members keep their own connections.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)

  await deleteOrganizationConnector(useDb(), change, connector)
  logOrganizationConnectorChange(event, change, 'connector-deleted', {
    connectorId: connector.id,
  })

  return { success: true }
})
