import type { ProjectItemList } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { SPACE_ITEM_KINDS } from '#shared/utils/space-sharing'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { addProjectItem } from '~~/server/utils/space-shares/project-items'
import { openSpaceShareChange } from '~~/server/utils/space-shares/request'

const bodySchema = z.object({
  kind: z.enum(SPACE_ITEM_KINDS),
  id: z.string().min(1).max(64),
  /** The item of the project that gets a new version. */
  replaces: z.string().min(1).max(64).optional(),
})

/** Gives a copy of the newest version to the project. */
export default defineEventHandler(async (event): Promise<ProjectItemList> => {
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { db, userId, params } = await openSpaceShareChange(
    event,
    'project-add',
  )

  return await addProjectItem(
    db,
    userId,
    params.id ?? '',
    body.data,
    useRequestLogger(event),
  )
})
