import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { toOrganizationGoogleMode } from '#shared/utils/organization-google'
import { disconnectGoogleConnection } from '~~/server/utils/google/connection'
import { requireGoogleAccess } from '~~/server/utils/google/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireOrganizationMember } from '~~/server/utils/organizations/request'

/**
 * Ends the member's own connection for this organization. It works also when
 * the organization is suspended or turned Google off.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleAccess(event, {
    write: true,
    rateLimit: 'write',
    feature: false,
  })
  const { organization } = await requireOrganizationMember(event, {
    isWayOut: true,
  })
  const result = await disconnectGoogleConnection({
    db: useDb(),
    userId,
    clientMode: toOrganizationGoogleMode(organization.id),
    logger: useRequestLogger(event),
  })

  if (!result.disconnected) {
    throw createError({
      message: 'Google is not connected',
      status: 404,
      why: 'There is no Google connection to disconnect',
      fix: 'Reload the page',
    })
  }

  return { disconnected: true, revoked: result.revoked }
})
