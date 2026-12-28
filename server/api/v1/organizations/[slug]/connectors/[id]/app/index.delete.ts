import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  deleteConnectorApp,
} from '~~/server/utils/organizations/connector-app'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'

/**
 * Deletes the app that members sign in through. Their sign-ins end, and they
 * sign in again the way the service offers without it.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const db = useDb()

  await deleteConnectorApp(db, change, connector)
  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'app-deleted', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
