import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { FEEDBACK_CHANNELS, FEEDBACK_STATUSES } from '#shared/utils/feedback'
import {
  FEEDBACK_ADMIN_HAS,
  FEEDBACK_ADMIN_SORTS,
  listFeedbackForAdmin,
} from '~~/server/utils/feedback/admin'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100
const MAX_OFFSET = 100_000

const querySchema = z.object({
  status: z.enum([...FEEDBACK_STATUSES, 'all']).default('open'),
  rating: z.enum(['any', 'none', '1', '2', '3', '4', '5']).default('any'),
  has: z.enum(FEEDBACK_ADMIN_HAS).default('any'),
  channel: z.enum([...FEEDBACK_CHANNELS, 'any']).default('any'),
  sort: z.enum(FEEDBACK_ADMIN_SORTS).default('newest'),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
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

  const { status, rating, channel, ...rest } = query.data
  const result = await listFeedbackForAdmin({
    db: useDb(),
    ...rest,
    status: status === 'all' ? undefined : status,
    rating: rating === 'any'
      ? undefined
      : rating === 'none' ? 'none' : Number(rating),
    channel: channel === 'any' ? undefined : channel,
  })

  logFeatureAdminRead(useRequestLogger(event), 'feedback', result.items.length)

  return result
})
