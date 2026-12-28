import { defineEventHandler } from 'nuxt/server'
import { declineJoinRequest } from '~~/server/utils/organizations/join'
import {
  createJoinRequestGoneError,
  logOrganizationJoinChange,
  openJoinRequestAnswer,
  readIdParam,
} from '~~/server/utils/organizations/join-request'

/** The person can then join only by an invitation. */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await openJoinRequestAnswer(event)
  const requestId = readIdParam(event)

  if (
    requestId === null
    || !await declineJoinRequest(useDb(), organization.id, requestId)
  ) {
    throw createJoinRequestGoneError()
  }

  logOrganizationJoinChange(event, {
    action: 'join-request-decline',
    userId,
    organizationId: organization.id,
  }, { requestId })

  return { success: true }
})
