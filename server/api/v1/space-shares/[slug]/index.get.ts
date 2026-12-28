import type { SharedSpaceChat } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { readSharedChat } from '~~/server/utils/space-shares/reader'
import { openSpaceShareRequest } from '~~/server/utils/space-shares/request'

/** A shared chat, for its author and the people it is shared with. */
export default defineEventHandler(async (event): Promise<SharedSpaceChat> => {
  const { db, userId, slug } = await openSpaceShareRequest(event)

  return await readSharedChat(db, userId, slug)
})
