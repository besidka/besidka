import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { FEEDBACK_REPLY_MAX } from '#shared/utils/feedback'
import {
  replyToFeedback,
  resendFeedbackReply,
} from '~~/server/utils/feedback/admin'
import { readFeedbackReferenceParam } from '~~/server/utils/feedback/admin-request'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

const bodySchema = z.union([
  z.object({
    body: z.string().trim().min(1).max(FEEDBACK_REPLY_MAX),
    close: z.boolean().default(true),
  }),
  z.object({
    resendReplyId: z.number().int().positive(),
  }),
])

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const id = readFeedbackReferenceParam(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  event.res.headers.set('Cache-Control', 'private, no-store')

  if ('resendReplyId' in body.data) {
    return await resendFeedbackReply(context, {
      id,
      replyId: body.data.resendReplyId,
    })
  }

  return await replyToFeedback(context, {
    id,
    body: body.data.body,
    close: body.data.close,
  })
})
