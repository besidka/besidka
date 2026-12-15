import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { adminUserUsageQuerySchema } from '#shared/utils/features/admin-schemas'
import { requireAdmin } from '~~/server/utils/features/guards'
import {
  logFeatureAdminRead,
  requireExistingUser,
} from '~~/server/utils/features/admin'
import { readAdminIdParam } from '~~/server/utils/features/admin-request'
import { getAdminUserUsage } from '~~/server/utils/admin/user-usage'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const userId = readAdminIdParam(event)
  const query = await getValidatedQuery(
    event,
    adminUserUsageQuerySchema.safeParse,
  )

  if (query.error) {
    throw createError({
      message: 'Invalid period',
      status: 400,
      why: 'admin_user_usage_period_invalid',
    })
  }

  const db = useDb()
  const logger = useRequestLogger(event)

  await requireExistingUser(db, userId)

  const usage = await getAdminUserUsage({
    db,
    kv: useKV(),
    userId,
    period: query.data.period,
    logger,
  })

  logFeatureAdminRead(logger, 'user_usage', 1, { targetUserId: userId })

  return usage
})
