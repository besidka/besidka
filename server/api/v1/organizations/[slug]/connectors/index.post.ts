import type { AddConnectorResult } from '~~/server/utils/organizations/connector-store'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  MAX_ORGANIZATION_CONNECTORS,
} from '#shared/utils/organization-connectors'
import {
  connectorTargetSchema,
  resolveConnectTarget,
} from '~~/server/utils/connectors/connect-target'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  addOrganizationConnector,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'

function createRefusal(
  result: Exclude<AddConnectorResult, 'added'>,
  host: string,
) {
  if (result === 'blocked') {
    return createError({
      message: `${host} is blocked`,
      status: 409,
      why: 'A blocked host wins over the list.',
      fix: 'Unblock it first.',
    })
  }

  return createError({
    message: result === 'listed'
      ? 'This connector is on the list already'
      : `The list can have ${MAX_ORGANIZATION_CONNECTORS} connectors`,
    status: 409,
  })
}

/**
 * Puts a connector on the list, from the directory or by its address. No
 * request goes to the server, and its tools are off until a review.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readConnectorChangeBody(event, connectorTargetSchema)
  const db = useDb()
  const target = await resolveConnectTarget(event, db, body)
  const result = await addOrganizationConnector(db, change, target)

  if (result !== 'added') {
    throw createRefusal(result, target.host)
  }

  logOrganizationConnectorChange(event, change, 'connector-added', {
    ...(target.presetId ? { presetId: target.presetId } : {}),
  })

  return { success: true }
})
