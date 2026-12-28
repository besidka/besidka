import { defineEventHandler } from 'nuxt/server'
import {
  connectorTargetSchema,
  resolveConnectTarget,
} from '~~/server/utils/connectors/connect-target'
import {
  addConnectorToList,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'

/**
 * Puts a connector on the list, from the directory or by its address. No
 * request goes to the server, and its tools are off until a review.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readConnectorChangeBody(event, connectorTargetSchema)
  const target = await resolveConnectTarget(event, useDb(), body)

  await addConnectorToList(event, change, target)

  return { success: true }
})
