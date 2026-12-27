import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { deleteOwnerlessProject } from '~~/server/utils/projects/ownerless'
import {
  openOwnerlessProjectChange,
} from '~~/server/utils/projects/ownerless-request'

/** Everybody keeps their chats, outside the project. */
export default defineEventHandler(async (event) => {
  const { organization, projectId } = await openOwnerlessProjectChange(
    event,
    'ownerless-project-delete',
  )

  await deleteOwnerlessProject(
    useDb(),
    organization.id,
    projectId,
    useRequestLogger(event),
  )

  return { success: true }
})
