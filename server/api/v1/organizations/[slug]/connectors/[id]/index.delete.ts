import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  deleteOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'

/**
 * Deletes a connector from the list with its people and the rules of its
 * tools, and ends the sign-ins of the members to it.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)

  const db = useDb()

  await deleteOrganizationConnector(db, change, connector)
  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'connector-deleted', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
