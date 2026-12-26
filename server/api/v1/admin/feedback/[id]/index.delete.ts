import { defineEventHandler } from 'nuxt/server'
import { deleteFeedbackForAdmin } from '~~/server/utils/feedback/admin'
import { readFeedbackReferenceParam } from '~~/server/utils/feedback/admin-request'
import { createFeatureAdminWriteContext } from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  event.res.headers.set('Cache-Control', 'private, no-store')

  return await deleteFeedbackForAdmin(context, {
    id: readFeedbackReferenceParam(event),
  })
})
