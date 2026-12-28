import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { copySharedChat } from '~~/server/utils/space-shares/reader'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  messageId: z.string().min(1).max(64).optional(),
}).optional()

/** A private chat of the reader that goes on from the shared one. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, slug } = await openSpaceShareChange(event, 'copy')

  return await copySharedChat(
    db,
    userId,
    slug,
    body.data?.messageId,
    useRequestLogger(event),
  )
})
