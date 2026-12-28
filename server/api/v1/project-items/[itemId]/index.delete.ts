import type { ProjectItemList } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { deleteProjectItem } from '~~/server/utils/space-shares/project-items'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

/** Deletes it from the project for good. The original of its author stays. */
export default defineEventHandler(async (event): Promise<ProjectItemList> => {
  const { db, userId, params } = await openSpaceShareChange(
    event,
    'project-delete',
  )

  return await deleteProjectItem(
    db,
    userId,
    params.itemId ?? '',
    useRequestLogger(event),
  )
})
