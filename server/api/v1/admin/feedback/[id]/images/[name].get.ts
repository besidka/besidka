import { defineEventHandler } from 'nuxt/server'
import { readFeedbackImageForAdmin } from '~~/server/utils/feedback/admin'
import {
  readFeedbackImageNameParam,
  readFeedbackReferenceParam,
} from '~~/server/utils/feedback/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'

/**
 * Serves one feedback screenshot to an admin only, never cached and never
 * sniffed. Users cannot read their screenshots back.
 */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const image = await readFeedbackImageForAdmin({
    db: useDb(),
    id: readFeedbackReferenceParam(event),
    name: readFeedbackImageNameParam(event),
  })

  applyResponseHeaders(event, {
    'Content-Type': image.type,
    'Content-Length': image.size.toString(),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'default-src \'none\'; sandbox',
  })

  return image.body
})
