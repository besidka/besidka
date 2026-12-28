import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { updateChatShare } from '~~/server/utils/space-shares/chat'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  includeGoogleContent: z.boolean().optional(),
})

/** Readers see the chat as it is now, with the messages that are new. */
export default defineEventHandler(async (event): Promise<ChatSpaceSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, slug } = await openSpaceShareChange(event, 'update')

  return await updateChatShare(db, userId, slug, body.data)
})
