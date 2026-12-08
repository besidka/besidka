import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import { requireAdmin } from '~~/server/utils/features/guards'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import {
  FUNNEL_WINDOWS,
  readActivationFunnel,
} from '~~/server/utils/analytics/funnel'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const query = await getValidatedQuery(event, z.object({
    days: z.coerce.number().pipe(z.union([
      z.literal(FUNNEL_WINDOWS[0]),
      z.literal(FUNNEL_WINDOWS[1]),
    ])).default(30),
  }).safeParse)

  if (query.error) {
    throw createError({
      message: 'Invalid query',
      status: 400,
      why: query.error.message,
    })
  }

  const funnel = await readActivationFunnel(useDb(), query.data.days)

  logFeatureAdminRead(
    useRequestLogger(event),
    'funnel',
    funnel.steps[0]?.count ?? 0,
  )

  return funnel
})
