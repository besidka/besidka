import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { cancelJoinRequest } from '~~/server/utils/organizations/join'
import {
  limitJoinChanges,
  logOrganizationJoin,
  requireJoinableOrganization,
  requireJoiner,
} from '~~/server/utils/organizations/join-request'

/** Takes back the request of the signed-in person. */
export default defineEventHandler(async (event) => {
  const joiner = await requireJoiner(event)

  await limitJoinChanges(event, joiner.userId)

  const target = await requireJoinableOrganization(joiner)
  const organizationId = Number(target.organizationId)

  if (!await cancelJoinRequest(useDb(), joiner.userId, organizationId)) {
    throw createError({
      message: 'You have no open request',
      status: 404,
    })
  }

  logOrganizationJoin(event, {
    action: 'join-request-cancel',
    userId: joiner.userId,
    organizationId,
  })

  return { success: true }
})
