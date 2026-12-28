import type { ProjectSharing } from '#shared/types/project-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { PROJECT_SHARE_ROLES } from '#shared/utils/project-sharing'
import {
  changeProjectPersonRole,
  loadProjectSharing,
} from '~~/server/utils/projects/sharing'
import {
  openProjectSharingChange,
} from '~~/server/utils/projects/sharing-request'

const bodySchema = z.object({
  role: z.enum(PROJECT_SHARE_ROLES),
})

export default defineEventHandler(async (event): Promise<ProjectSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, projectId, personId } = await openProjectSharingChange(
    event,
    'person-role',
  )

  await changeProjectPersonRole(
    db,
    userId,
    projectId,
    personId,
    body.data.role,
  )

  return await loadProjectSharing(db, userId, projectId)
})
