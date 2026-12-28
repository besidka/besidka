import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  MAX_ORGANIZATION_CONNECTOR_PEOPLE,
} from '#shared/utils/organization-connectors'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  addOrganizationConnectorPerson,
} from '~~/server/utils/organizations/connector-store'

const bodySchema = z.strictObject({ email: z.string().max(320) })

/** Adds a member to the people who can use a connector. */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const { email } = await readConnectorChangeBody(event, bodySchema)
  const isAdded = await addOrganizationConnectorPerson(
    useDb(),
    change,
    connector,
    email,
  )

  if (isAdded === null) {
    throw createError({
      message: 'No member has this email address',
      status: 404,
      fix: 'Invite this person to the organization first.',
    })
  }

  if (!isAdded) {
    throw createError({
      message: 'This person is on the list already, or the list is full',
      status: 409,
      why: `A connector can have ${MAX_ORGANIZATION_CONNECTOR_PEOPLE} chosen `
        + 'people.',
    })
  }

  logOrganizationConnectorChange(event, change, 'person-added', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
