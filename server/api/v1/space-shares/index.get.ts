import type { SpaceShareSummary } from '#shared/types/space-sharing.d'
import { createError } from 'evlog'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { z } from 'zod'
import {
  SPACE_SHARE_LISTS,
  SPACE_SHARES_PAGE_SIZE,
} from '#shared/utils/space-sharing'
import { requireOpenProject } from '~~/server/utils/projects/access'
import { listSpaceShares } from '~~/server/utils/space-shares/reader'
import { openSpaceShareRequest } from '~~/server/utils/space-shares/request'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

const querySchema = z.object({
  list: z.enum(SPACE_SHARE_LISTS),
  projectId: z.string().min(1).max(64).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(100)
    .default(SPACE_SHARES_PAGE_SIZE),
})

/** What people share inside the organization on the screen. */
export default defineEventHandler(async (
  event,
): Promise<{ items: SpaceShareSummary[], hasMore: boolean }> => {
  const query = querySchema.safeParse(getQuery(event))

  if (!query.success) {
    throw createError({
      message: 'Invalid query parameters',
      status: 400,
      why: query.error.message,
    })
  }

  const { db, userId } = await openSpaceShareRequest(event)
  const { projectId, ...page } = query.data
  const organizationId = projectId === undefined
    ? await resolveRequestSpace(event, userId)
    : (await requireOpenProject(db, userId, projectId)).organizationId

  if (organizationId === null) {
    return { items: [], hasMore: false }
  }

  return await listSpaceShares(db, userId, {
    organizationId,
    projectId,
    ...page,
  })
})
