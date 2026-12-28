import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { loadItemSharing } from '~~/server/utils/space-shares/items'
import {
  openSpaceShareRequest,
  readSpaceItemRef,
} from '~~/server/utils/space-shares/request'

/** What the windows "Share" and "Add to project" of the author show. */
export default defineEventHandler(async (event): Promise<SpaceItemSharing> => {
  const request = await openSpaceShareRequest(event)

  return await loadItemSharing(
    request.db,
    request.userId,
    readSpaceItemRef(request),
  )
})
