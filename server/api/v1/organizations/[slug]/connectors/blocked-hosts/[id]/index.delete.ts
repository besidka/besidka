import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  logOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  unblockOrganizationHost,
} from '~~/server/utils/organizations/connector-store'
import { readIdParam } from '~~/server/utils/organizations/join-request'
import { openOrganizationPolicyChange } from '~~/server/utils/organizations/policy-request'

export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const blockedHostId = readIdParam(event)
  const host = blockedHostId === null
    ? null
    : await unblockOrganizationHost(useDb(), change, blockedHostId)

  if (!host) {
    throw createError({
      message: 'This address is not blocked any more',
      status: 404,
    })
  }

  logOrganizationConnectorChange(event, change, 'host-unblocked', { host })

  return { host }
})
