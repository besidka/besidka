import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  ORGANIZATION_CONNECTOR_ACCESS,
} from '#shared/utils/organization-connectors'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  setOrganizationConnectorAccess,
  setOrganizationConnectorEnabled,
} from '~~/server/utils/organizations/connector-store'

const bodySchema = z.union([
  z.strictObject({ isEnabled: z.boolean() }),
  z.strictObject({ access: z.enum(ORGANIZATION_CONNECTOR_ACCESS) }),
])

/** Turns a listed connector on or off, or changes who can use it. */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const body = await readConnectorChangeBody(event, bodySchema)
  const db = useDb()

  if ('isEnabled' in body) {
    await setOrganizationConnectorEnabled(
      db,
      change,
      connector,
      body.isEnabled,
    )
    logOrganizationConnectorChange(
      event,
      change,
      body.isEnabled ? 'connector-on' : 'connector-off',
      { connectorId: connector.id, host: connector.host },
    )

    return { success: true }
  }

  await setOrganizationConnectorAccess(db, change, connector, body.access)
  logOrganizationConnectorChange(
    event,
    change,
    body.access === 'chosen' ? 'access-chosen' : 'access-everyone',
    { connectorId: connector.id, host: connector.host },
  )

  return { success: true }
})
