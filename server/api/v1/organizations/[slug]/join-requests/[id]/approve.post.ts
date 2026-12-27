import { defineEventHandler } from 'nuxt/server'
import {
  approveJoinRequest,
  isOrganizationFull,
  listOpenJoinRequests,
} from '~~/server/utils/organizations/join'
import { sendJoinApprovedEmail } from '~~/server/utils/organizations/join-emails'
import {
  createJoinRequestGoneError,
  createNoSeatsError,
  logOrganizationJoin,
  openJoinRequestAnswer,
  readIdParam,
} from '~~/server/utils/organizations/join-request'

/** Makes the person a member, if their address still opens the way. */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await openJoinRequestAnswer(event)
  const db = useDb()
  const requestId = readIdParam(event)
  const [request] = requestId === null
    ? []
    : await listOpenJoinRequests(db, organization.id, requestId)

  if (!request) {
    throw createJoinRequestGoneError()
  }

  if (!await approveJoinRequest(db, request, organization.id)) {
    throw await isOrganizationFull(db, organization.id, request.email)
      ? createNoSeatsError('Remove a member or cancel an invitation first.')
      : createJoinRequestGoneError()
  }

  logOrganizationJoin(event, {
    action: 'join-request-approve',
    userId,
    organizationId: organization.id,
  }, { newMemberUserId: request.userId })
  await sendJoinApprovedEmail(event, organization, request)

  return { success: true }
})
