import { defineEventHandler } from 'nuxt/server'
import { getFeedbackStatsForAdmin } from '~~/server/utils/feedback/admin'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const stats = await getFeedbackStatsForAdmin({ db: useDb() })

  logFeatureAdminRead(useRequestLogger(event), 'feedback-stats', 1)

  return stats
})
