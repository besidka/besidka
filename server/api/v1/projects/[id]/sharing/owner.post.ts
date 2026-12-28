import type { ProjectSharing } from '#shared/types/project-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  handOverProject,
  loadProjectSharing,
} from '~~/server/utils/projects/sharing'
import {
  openProjectSharingChange,
} from '~~/server/utils/projects/sharing-request'

const bodySchema = z.object({
  personId: z.string().min(1).max(20),
})

/** The owner hands the project over to a person who is in it. */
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
    'owner-change',
  )

  await handOverProject(db, userId, projectId, body.data.personId)

  return await loadProjectSharing(db, userId, projectId)
})
