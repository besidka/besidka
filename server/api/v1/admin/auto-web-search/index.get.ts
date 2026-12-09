import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { loadAutoWebSearchFeedbackStats } from '~~/server/utils/chats/auto-web-search-feedback-stats'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const querySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
})

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const query = await getValidatedQuery(event, querySchema.safeParse)

  if (query.error) {
    throw createError({
      message: 'Invalid query',
      status: 400,
      why: query.error.message,
    })
  }

  const stats = await loadAutoWebSearchFeedbackStats(useDb(), query.data.days)

  logFeatureAdminRead(
    useRequestLogger(event),
    'auto-web-search-feedback',
    stats.recent.length,
  )

  return stats
})
