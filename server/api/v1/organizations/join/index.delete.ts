import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { cancelJoinRequests } from '~~/server/utils/organizations/join'
import {
  limitJoinChanges,
  logOrganizationJoin,
  requireJoiner,
} from '~~/server/utils/organizations/join-request'

/** Takes back the open request of the signed-in person. */
export default defineEventHandler(async (event) => {
  const joiner = await requireJoiner(event)

  await limitJoinChanges(event, joiner.userId)

  const [organizationId, ...others]
    = await cancelJoinRequests(useDb(), joiner.userId)

  if (organizationId === undefined) {
    throw createError({
      message: 'You have no open request',
      status: 404,
    })
  }

  logOrganizationJoin(event, {
    action: 'join-request-cancel',
    userId: joiner.userId,
    organizationId,
  }, { otherRequests: others.length })

  return { success: true }
})
