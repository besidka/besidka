import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  deleteConnectorAccount,
} from '~~/server/utils/organizations/connector-account'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'

/**
 * Deletes the one key that everybody uses for this connector. Each member
 * signs in to it again.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const db = useDb()

  await deleteConnectorAccount(db, change, connector)
  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'account-deleted', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
