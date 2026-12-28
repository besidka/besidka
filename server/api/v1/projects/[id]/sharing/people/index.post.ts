import type { ProjectSharing } from '#shared/types/project-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { PROJECT_SHARE_ROLES } from '#shared/utils/project-sharing'
import {
  addProjectPerson,
  loadProjectSharing,
} from '~~/server/utils/projects/sharing'
import {
  openProjectSharingChange,
} from '~~/server/utils/projects/sharing-request'

const bodySchema = z.object({
  email: z.string().trim().min(3).max(320),
  role: z.enum(PROJECT_SHARE_ROLES),
})

export default defineEventHandler(async (event): Promise<ProjectSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Enter the email address of a member',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, projectId } = await openProjectSharingChange(
    event,
    'person-add',
  )

  await addProjectPerson(db, userId, projectId, body.data)

  return await loadProjectSharing(db, userId, projectId)
})
