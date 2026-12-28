import type { ProjectSharing } from '#shared/types/project-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { loadProjectSharing } from '~~/server/utils/projects/sharing'
import { openProjectSharing } from '~~/server/utils/projects/sharing-request'

/** Who a project is shared with, for everybody who can open it. */
export default defineEventHandler(async (event): Promise<ProjectSharing> => {
  const { db, userId, projectId } = await openProjectSharing(event)

  return await loadProjectSharing(db, userId, projectId)
})
