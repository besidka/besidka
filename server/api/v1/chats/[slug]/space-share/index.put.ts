import type { ChatSpaceSharing } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { SPACE_SHARE_AUDIENCES } from '#shared/utils/space-sharing'
import { shareChat } from '~~/server/utils/space-shares/chat'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  audience: z.enum(SPACE_SHARE_AUDIENCES),
  showFiles: z.boolean(),
  /** Adds one member to the chosen people. */
  email: z.string().trim().toLowerCase().pipe(z.email().max(320)).optional(),
  /** The person confirmed the Google data that the window names. */
  includeGoogleContent: z.boolean().optional(),
})

/** Shares the chat, or changes who can open it. */
export default defineEventHandler(async (event): Promise<ChatSpaceSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, slug } = await openSpaceShareChange(event, 'settings')

  return await shareChat(db, userId, slug, body.data)
})
