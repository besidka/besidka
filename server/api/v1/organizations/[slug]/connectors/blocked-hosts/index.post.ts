import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  MAX_ORGANIZATION_BLOCKED_HOSTS,
  normalizeBlockedHostInput,
} from '#shared/utils/organization-connectors'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  blockOrganizationHost,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'
import {
  pushConnectorAnswer,
} from '~~/server/utils/organizations/requested-connectors-notify'

const bodySchema = z.strictObject({ address: z.string().max(2000) })

/**
 * Blocks every connector on a host and on everything under it, and ends the
 * sign-ins of the members to the listed ones. The open requests for one are
 * declined.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const { address } = await readConnectorChangeBody(event, bodySchema)
  const host = normalizeBlockedHostInput(address)

  if (!host) {
    throw createError({
      message: 'Enter an address such as mcp.example.com',
      status: 400,
    })
  }

  const db = useDb()

  const { isBlocked, declinedUserIds } = await blockOrganizationHost(
    db,
    change,
    host,
  )

  pushConnectorAnswer(event, change.organizationId, declinedUserIds)

  if (!isBlocked) {
    throw createError({
      message: `${host} is blocked already, or the list is full`,
      status: 409,
      why: `An organization can block ${MAX_ORGANIZATION_BLOCKED_HOSTS} `
        + 'addresses.',
    })
  }

  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'host-blocked', { host })

  return { host }
})
