import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { stopChatShare } from '~~/server/utils/space-shares/chat'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

/** Nobody but the author can open the chat any more. */
export default defineEventHandler(async (event): Promise<ChatSpaceSharing> => {
  const { db, userId, slug } = await openSpaceShareChange(event, 'stop')

  return await stopChatShare(db, userId, slug)
})
