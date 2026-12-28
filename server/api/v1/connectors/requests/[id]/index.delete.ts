import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { readIdParam } from '~~/server/utils/organizations/join-request'
import {
  takeBackConnectorRequest,
} from '~~/server/utils/organizations/requested-connectors'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

/**
 * Takes back an open request of one's own. A request of somebody else gets
 * the same 404 as one that does not exist.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireConnectorAccess(event)
  const organizationId = await resolveRequestSpace(event, userId)
  const requestId = readIdParam(event)
  const isTakenBack = organizationId !== null
    && requestId !== null
    && await takeBackConnectorRequest(
      useDb(),
      { organizationId, userId },
      requestId,
    )

  if (!isTakenBack) {
    throw createError({
      message: 'This request is not open any more',
      status: 404,
      fix: 'Load the page again.',
    })
  }

  useRequestLogger(event).set({
    attributes: {
      organization: { action: 'connector-request-taken-back', organizationId },
    },
  })

  return { success: true }
})
