import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  MAX_ORGANIZATION_BLOCKED_HOSTS,
  normalizeBlockedHostInput,
} from '#shared/utils/organization-connectors'
import {
  logOrganizationConnectorChange,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import {
  blockOrganizationHost,
} from '~~/server/utils/organizations/connector-store'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'

const bodySchema = z.strictObject({ address: z.string().max(2000) })

/** Blocks every connector on a host and on everything under it. */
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

  if (!await blockOrganizationHost(useDb(), change, host)) {
    throw createError({
      message: `${host} is blocked already, or the list is full`,
      status: 409,
      why: `An organization can block ${MAX_ORGANIZATION_BLOCKED_HOSTS} `
        + 'addresses.',
    })
  }

  logOrganizationConnectorChange(event, change, 'host-blocked')

  return { host }
})
