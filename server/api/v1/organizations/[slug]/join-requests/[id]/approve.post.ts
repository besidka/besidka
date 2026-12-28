import { defineEventHandler } from 'nuxt/server'
import { loadOrganizationAccess } from '~~/server/utils/organizations/access'
import {
  approveJoinRequest,
  isOrganizationFull,
  listOpenJoinRequests,
} from '~~/server/utils/organizations/join'
import { sendJoinApprovedEmail } from '~~/server/utils/organizations/join-emails'
import {
  createJoinRequestGoneError,
  createNoSeatsError,
  logOrganizationJoinChange,
  openJoinRequestAnswer,
  readIdParam,
} from '~~/server/utils/organizations/join-request'

/**
 * Makes the person a member, if their address still opens the way and they can
 * still use organizations, like for an invitation that they accept.
 */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await openJoinRequestAnswer(event)
  const db = useDb()
  const requestId = readIdParam(event)
  const [request] = requestId === null
    ? []
    : await listOpenJoinRequests(db, organization.id, requestId)

  if (!request || !(await loadOrganizationAccess(db, request.userId)).canUse) {
    throw createJoinRequestGoneError()
  }

  if (!await approveJoinRequest(db, request, organization.id)) {
    throw await isOrganizationFull(db, organization.id, request.email)
      ? createNoSeatsError('Remove a member or cancel an invitation first.')
      : createJoinRequestGoneError()
  }

  logOrganizationJoinChange(event, {
    action: 'join-request-approve',
    userId,
    organizationId: organization.id,
  }, { memberUserId: request.userId })
  await sendJoinApprovedEmail(event, organization, request)

  return { success: true }
})
