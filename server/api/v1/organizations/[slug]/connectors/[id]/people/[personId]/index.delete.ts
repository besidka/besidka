import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  removeOrganizationConnectorPerson,
} from '~~/server/utils/organizations/connector-store'
import { readIdParam } from '~~/server/utils/organizations/join-request'

export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const personId = readIdParam(event, 'personId')

  if (personId === null) {
    throw createError({ message: 'Invalid person', status: 400 })
  }

  await removeOrganizationConnectorPerson(
    useDb(),
    change,
    connector,
    personId,
  )
  logOrganizationConnectorChange(event, change, 'person-removed', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
