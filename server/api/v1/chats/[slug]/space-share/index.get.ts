import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { loadChatSharing } from '~~/server/utils/space-shares/chat'
import { openSpaceShareRequest } from '~~/server/utils/space-shares/request'

/** What the share window of the author shows. */
export default defineEventHandler(async (event): Promise<ChatSpaceSharing> => {
  const { db, userId, slug } = await openSpaceShareRequest(event)

  return await loadChatSharing(db, userId, slug)
})
