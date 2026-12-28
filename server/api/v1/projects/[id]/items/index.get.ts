import type { ProjectItemList } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { listProjectItems } from '~~/server/utils/space-shares/project-items'
import { openSpaceShareRequest } from '~~/server/utils/space-shares/request'

/** Artifacts and documents that belong to the project. */
export default defineEventHandler(async (event): Promise<ProjectItemList> => {
  const { db, userId, params } = await openSpaceShareRequest(event)

  return await listProjectItems(db, userId, params.id ?? '')
})
