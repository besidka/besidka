import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { FEEDBACK_NOTE_MAX } from '#shared/utils/feedback'
import { setFeedbackNote } from '~~/server/utils/feedback/admin'
import { readFeedbackReferenceParam } from '~~/server/utils/feedback/admin-request'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

const bodySchema = z.object({
  note: z.string().max(FEEDBACK_NOTE_MAX),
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

  return await setFeedbackNote(context, { id, note: body.data.note })
})
