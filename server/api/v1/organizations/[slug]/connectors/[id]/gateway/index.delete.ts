import { defineEventHandler } from 'nuxt/server'
import {
  deleteConnectorGateway,
} from '~~/server/utils/organizations/connector-gateway'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'

/** Deletes the headers for the gateway in front of this connector. */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)

  await deleteConnectorGateway(useDb(), change, connector)
  logOrganizationConnectorChange(event, change, 'gateway-deleted', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
