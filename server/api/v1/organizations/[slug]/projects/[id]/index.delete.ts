import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { deleteOwnerlessProject } from '~~/server/utils/projects/ownerless'
import {
  openOwnerlessProjectChange,
} from '~~/server/utils/projects/ownerless-request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

/** Everybody keeps their chats, outside the project. */
export default defineEventHandler(async (event) => {
  const { organization, projectId, userId } = await openOwnerlessProjectChange(
    event,
    'ownerless-project-delete',
  )

  await deleteOwnerlessProject(
    useDb(),
    organization.id,
    projectId,
    useRequestLogger(event),
  )
  reportAdminChange(event, {
    organizationId: organization.id,
    actorUserId: userId,
  }, 'ownerless-project-delete')

  return { success: true }
})
