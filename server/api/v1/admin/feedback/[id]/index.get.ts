import { defineEventHandler } from 'nuxt/server'
import { getFeedbackDetailForAdmin } from '~~/server/utils/feedback/admin'
import { readFeedbackReferenceParam } from '~~/server/utils/feedback/admin-request'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const detail = await getFeedbackDetailForAdmin({
    db: useDb(),
    id: readFeedbackReferenceParam(event),
  })

  logFeatureAdminRead(useRequestLogger(event), 'feedback', 1)

  return detail
})
