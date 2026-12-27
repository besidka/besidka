import type { ProjectSharing } from '#shared/types/project-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  PROJECT_AUDIENCES,
  PROJECT_SHARE_ROLES,
} from '#shared/utils/project-sharing'
import {
  loadProjectSharing,
  setProjectAudience,
} from '~~/server/utils/projects/sharing'
import {
  openProjectSharingChange,
} from '~~/server/utils/projects/sharing-request'

const bodySchema = z.object({
  audience: z.enum(PROJECT_AUDIENCES).nullable(),
  everyoneRole: z.enum(PROJECT_SHARE_ROLES).optional(),
})

/** The owner decides who the project is for. */
export default defineEventHandler(async (event): Promise<ProjectSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, projectId } = await openProjectSharingChange(
    event,
    'audience',
  )

  await setProjectAudience(db, userId, projectId, body.data)

  return await loadProjectSharing(db, userId, projectId)
})
