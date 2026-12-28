import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { updateItemShare } from '~~/server/utils/space-shares/items'
import {
  openSpaceShareChange,
  readSpaceItemRef,
} from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  includeGoogleContent: z.boolean().optional(),
})

/** Readers see the newest version from now on. */
export default defineEventHandler(async (event): Promise<SpaceItemSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const request = await openSpaceShareChange(event, 'update')

  return await updateItemShare(
    request.db,
    request.userId,
    readSpaceItemRef(request),
    body.data,
  )
})
