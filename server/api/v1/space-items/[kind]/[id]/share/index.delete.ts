import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { stopItemShare } from '~~/server/utils/space-shares/items'
import {
  openSpaceShareChange,
  readSpaceItemRef,
} from '~~/server/utils/space-shares/request'

/** Nobody but the author can open it any more. */
export default defineEventHandler(async (event): Promise<SpaceItemSharing> => {
  const request = await openSpaceShareChange(event, 'stop')

  return await stopItemShare(
    request.db,
    request.userId,
    readSpaceItemRef(request),
  )
})
