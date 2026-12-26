import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { FEEDBACK_STATUSES } from '#shared/utils/feedback'
import { setFeedbackStatus } from '~~/server/utils/feedback/admin'
import { readFeedbackReferenceParam } from '~~/server/utils/feedback/admin-request'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

const bodySchema = z.object({
  status: z.enum(FEEDBACK_STATUSES),
})

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const id = readFeedbackReferenceParam(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  event.res.headers.set('Cache-Control', 'private, no-store')

  return await setFeedbackStatus(context, { id, status: body.data.status })
})
