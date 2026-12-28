import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { copySpaceShare } from '~~/server/utils/space-shares/reader'
import {
  openSpaceShareChange,
  requireSpaceItemFeature,
} from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  messageId: z.string().min(1).max(64).optional(),
}).optional()

/**
 * A private chat of the reader that goes on from the shared one, or a private
 * copy of the shared artifact or document.
 */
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

  return await copySpaceShare(
    db,
    userId,
    slug,
    body.data?.messageId,
    useRequestLogger(event),
    async (kind, organizationId) => {
      await requireSpaceItemFeature(event, kind, organizationId)
    },
  )
})
