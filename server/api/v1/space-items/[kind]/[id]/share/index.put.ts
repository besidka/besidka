import type { SpaceItemSharing } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { SPACE_SHARE_AUDIENCES } from '#shared/utils/space-sharing'
import { shareItem } from '~~/server/utils/space-shares/items'
import {
  openSpaceShareChange,
  readSpaceItemRef,
} from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  audience: z.enum(SPACE_SHARE_AUDIENCES),
  /** For the people of one project. */
  projectId: z.string().min(1).max(64).optional(),
  /** Adds one member to the chosen people. */
  email: z.string().trim().toLowerCase().pipe(z.email().max(320)).optional(),
  /** The person confirmed the Google data that the window names. */
  includeGoogleContent: z.boolean().optional(),
})

/** Shares the newest version, or changes who can open the shared one. */
export default defineEventHandler(async (event): Promise<SpaceItemSharing> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const request = await openSpaceShareChange(event, 'settings')

  return await shareItem(
    request.db,
    request.userId,
    readSpaceItemRef(request),
    body.data,
  )
})
