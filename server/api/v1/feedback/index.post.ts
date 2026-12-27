import { defineEventHandler } from 'nuxt/server'
import { FEEDBACK_MINUTE_WINDOW_SECONDS } from '#shared/utils/feedback'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  assertFeedbackRequestLength,
  assertFeedbackTurnstile,
  readFeedbackForm,
} from '~~/server/utils/feedback/request'
import {
  createFeedbackLimitError,
  findFeedbackLimit,
  submitFeedback,
} from '~~/server/utils/feedback/submit'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

function readRetryAfter(exception: unknown): number | null {
  if (!exception || typeof exception !== 'object') {
    return null
  }

  const retryAfter = (exception as { retryAfter?: unknown }).retryAfter

  return typeof retryAfter === 'number' ? retryAfter : null
}

/**
 * The web feedback form (BES-603): a star rating, a message, an optional
 * name and up to five screenshots, from a signed-in user. Turnstile runs
 * for every sender (owner decision D1, option B). The size, the early rate
 * limit and the check run before the body is read. No legal consent gate:
 * a user who refused the chat consent can still tell the owner why (D17).
 */
export default defineEventHandler(async (event) => {
  assertNotCrossSiteRequest(event)

  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  await requireFeature(event, 'feedback', null)

  const userId = parseInt(session.user.id)
  const db = useDb()

  assertFeedbackRequestLength(event)

  const earlyLimit = await findFeedbackLimit({
    db,
    userId,
    now: new Date(),
  })

  if (earlyLimit) {
    event.res.headers.set('Retry-After', String(earlyLimit.retryAfter))
    logger.set({
      attributes: {
        feedback: { operation: 'submit', outcome: 'early-limit' },
      },
    })

    throw createFeedbackLimitError(earlyLimit)
  }

  await assertFeedbackTurnstile(event, logger)

  const form = await readFeedbackForm(event)

  try {
    const result = await submitFeedback({
      db,
      userId,
      channel: form.channel,
      rating: form.rating,
      message: form.message,
      name: form.name,
      images: form.images,
      context: form.context,
      submissionKey: form.submissionKey,
      siteUrl: resolveRequestPublicOrigin(event),
      logger,
    })

    return {
      reference: result.reference,
      hasMessage: result.hasMessage,
      hasRating: result.hasRating,
      receiptSent: result.receiptSent,
      imagesStored: result.imagesStored,
      imagesFailed: result.imagesFailed,
      imagesDropped: result.imagesDropped,
      retryAfter: FEEDBACK_MINUTE_WINDOW_SECONDS,
    }
  } catch (exception) {
    const retryAfter = readRetryAfter(exception)

    if (retryAfter !== null) {
      event.res.headers.set('Retry-After', String(retryAfter))
    }

    throw exception
  }
})
