import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { defineEventHandler } from 'nuxt/server'
import { removeChatSharePerson } from '~~/server/utils/space-shares/chat'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

/** Removes one of the chosen people, who can be added again. */
export default defineEventHandler(async (event): Promise<ChatSpaceSharing> => {
  const { db, userId, slug, params } = await openSpaceShareChange(
    event,
    'person-remove',
  )

  return await removeChatSharePerson(db, userId, slug, params.personId ?? '')
})
