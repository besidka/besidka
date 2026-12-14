import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'
import { getRequestHeader } from 'nuxt/server'
import {
  FEEDBACK_DEVICES,
  FEEDBACK_IMAGES_MAX,
  FEEDBACK_MAX_REQUEST_BYTES,
  FEEDBACK_MESSAGE_MAX,
  FEEDBACK_NAME_MAX,
  FEEDBACK_TURNSTILE_ACTION,
  isFeedbackRating,
  isFeedbackWebChannel,
  normalizeFeedbackMessage,
} from '#shared/utils/feedback'
import type {
  FeedbackDevice,
  FeedbackWebChannel,
} from '#shared/utils/feedback'
import type { FeedbackContext } from '~~/server/db/schemas/feedback'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  assertFeedbackImageCount,
  prepareFeedbackImage,
} from '~~/server/utils/feedback/images'
import type { PreparedFeedbackImage } from '~~/server/utils/feedback/images'
import {
  TURNSTILE_MISCONFIGURED_CODE,
  TURNSTILE_MISSING_RESPONSE_CODE,
  verifyTurnstileToken,
} from '~~/server/utils/turnstile'

export const FEEDBACK_TURNSTILE_HEADER = 'x-captcha-response'

export const FEEDBACK_TURNSTILE_REQUIRED_CODE = 'turnstile_required'

export const FEEDBACK_TURNSTILE_FAILED_CODE = 'turnstile_failed'

export const FEEDBACK_TURNSTILE_UNAVAILABLE_CODE = 'turnstile_unavailable'

const TURNSTILE_TOKEN_MAX = 2048

const SUBMISSION_KEY_PATTERN = /^[\w-]{8,64}$/

const CONTEXT_PATH_PATTERN = /^\/[\w\-/:.()[\]*]{0,119}$/

const CONTEXT_BUILD_PATTERN = /^[\w.-]{1,64}$/

const CONTEXT_MAX_BYTES = 1024

const CONTROL_CHARACTERS_PATTERN = /\p{Cc}/gu

export interface FeedbackForm {
  rating: number | null
  message: string
  name: string | null
  channel: FeedbackWebChannel
  submissionKey: string | null
  context: FeedbackContext | null
  images: PreparedFeedbackImage[]
}

function createBadRequest(why: string, fix?: string) {
  return createError({
    message: 'The feedback could not be read.',
    status: 400,
    why,
    fix: fix ?? 'Reload the page and send the feedback again',
  })
}

/**
 * Checks the declared size before the body is read: 411 without a
 * Content-Length, 413 above five screenshots and the text fields.
 */
export function assertFeedbackRequestLength(event: RequestEvent): void {
  const header = getRequestHeader(event, 'content-length')
  const length = Number(header)

  if (!header || !Number.isFinite(length) || length <= 0) {
    throw createError({
      message: 'Content-Length required',
      status: 411,
      why: 'The request did not declare the size of its body',
      fix: 'Send the feedback as multipart form data',
    })
  }

  if (length > FEEDBACK_MAX_REQUEST_BYTES) {
    throw createError({
      message: 'The screenshots are too large to send together.',
      status: 413,
      why: `The request body is ${length} bytes; at most `
        + `${FEEDBACK_MAX_REQUEST_BYTES} are accepted`,
      fix: 'Remove a screenshot or attach smaller ones',
    })
  }
}

/**
 * Turnstile for every signed-in sender of the web form (owner decision D1,
 * option B). The token comes in a header so it is checked before the body
 * is read. Previews skip the check inside `verifyTurnstileToken`.
 */
export async function assertFeedbackTurnstile(
  event: RequestEvent,
  logger: LoggerLike,
): Promise<void> {
  const rawToken = getRequestHeader(event, FEEDBACK_TURNSTILE_HEADER)
  const token = rawToken && rawToken.length <= TURNSTILE_TOKEN_MAX
    ? rawToken
    : undefined
  const verification = await verifyTurnstileToken(token, {
    expectedAction: FEEDBACK_TURNSTILE_ACTION,
    remoteIp: getRequestHeader(event, 'cf-connecting-ip') ?? null,
  })

  logger.set({
    attributes: {
      feedbackTurnstile: {
        ok: verification.ok,
        skipped: verification.skipped,
        errorCodes: verification.errorCodes,
      },
    },
  })

  if (verification.ok) {
    return
  }

  if (verification.errorCodes.includes(TURNSTILE_MISCONFIGURED_CODE)) {
    throw createError({
      message: 'Feedback is unavailable right now.',
      status: 503,
      code: FEEDBACK_TURNSTILE_UNAVAILABLE_CODE,
      why: 'The anti-abuse check is required but not configured',
      fix: 'Write to the support address on the Help page',
    })
  }

  if (verification.errorCodes.includes(TURNSTILE_MISSING_RESPONSE_CODE)) {
    throw createError({
      message: 'Complete the check before sending.',
      status: 400,
      code: FEEDBACK_TURNSTILE_REQUIRED_CODE,
      why: 'Feedback needs the anti-abuse check',
      fix: 'Wait for the check to finish and send again',
    })
  }

  throw createError({
    message: 'The anti-abuse check failed.',
    status: 403,
    code: FEEDBACK_TURNSTILE_FAILED_CODE,
    why: 'Turnstile did not accept the check',
    fix: 'Send the feedback again',
  })
}

function readText(form: FormData, field: string): string {
  const value = form.get(field)

  return typeof value === 'string' ? value : ''
}

export function parseFeedbackRating(value: string): number | null {
  if (!value.trim()) {
    return null
  }

  const rating = Number(value)

  if (!isFeedbackRating(rating)) {
    throw createBadRequest('The rating must be a whole number from 1 to 5')
  }

  return rating
}

export function normalizeFeedbackName(value: string): string | null {
  const name = value.replace(CONTROL_CHARACTERS_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!name) {
    return null
  }

  if (name.length > FEEDBACK_NAME_MAX) {
    throw createBadRequest(
      `The name is longer than ${FEEDBACK_NAME_MAX} characters`,
      'Shorten the name',
    )
  }

  return name
}

function isFeedbackDevice(value: unknown): value is FeedbackDevice {
  return typeof value === 'string'
    && (FEEDBACK_DEVICES as readonly string[]).includes(value)
}

/**
 * Keeps only the four known context fields, each checked: the route
 * pattern (never the real path, so no chat slug or share token), the
 * device class, the standalone flag and the build id. Anything else is
 * dropped, and a bad value drops that field, never the feedback.
 */
export function parseFeedbackContext(value: string): FeedbackContext | null {
  if (!value || value.length > CONTEXT_MAX_BYTES) {
    return null
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(value)
  } catch {
    return null
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null
  }

  const source = parsed as Record<string, unknown>
  const context: FeedbackContext = {}

  if (
    typeof source.path === 'string'
    && CONTEXT_PATH_PATTERN.test(source.path)
  ) {
    context.path = source.path
  }

  if (isFeedbackDevice(source.device)) {
    context.device = source.device
  }

  if (typeof source.standalone === 'boolean') {
    context.standalone = source.standalone
  }

  if (
    typeof source.build === 'string'
    && CONTEXT_BUILD_PATTERN.test(source.build)
  ) {
    context.build = source.build
  }

  return Object.keys(context).length > 0 ? context : null
}

/**
 * Reads and checks the web form body. Images are checked one by one with
 * the profile photo helpers; nothing is stored here.
 */
export async function readFeedbackForm(
  event: RequestEvent,
): Promise<FeedbackForm> {
  let form: FormData

  try {
    form = await event.req.formData()
  } catch {
    throw createBadRequest('The request body is not valid multipart form data')
  }

  const channel = readText(form, 'channel')

  if (!isFeedbackWebChannel(channel)) {
    throw createBadRequest('The channel is not one of the web form places')
  }

  const message = normalizeFeedbackMessage(readText(form, 'message'))

  if (message.length > FEEDBACK_MESSAGE_MAX) {
    throw createBadRequest(
      `The message is longer than ${FEEDBACK_MESSAGE_MAX} characters`,
      'Shorten the message',
    )
  }

  const submissionKey = readText(form, 'submissionKey')

  if (submissionKey && !SUBMISSION_KEY_PATTERN.test(submissionKey)) {
    throw createBadRequest('The submission key is not valid')
  }

  const files = form.getAll('images').filter((entry) => {
    return entry instanceof File
  }) as File[]

  assertFeedbackImageCount(files.length)

  const images: PreparedFeedbackImage[] = []

  for (const file of files.slice(0, FEEDBACK_IMAGES_MAX)) {
    images.push(await prepareFeedbackImage(file))
  }

  return {
    rating: parseFeedbackRating(readText(form, 'rating')),
    message,
    name: normalizeFeedbackName(readText(form, 'name')),
    channel,
    submissionKey: submissionKey || null,
    context: parseFeedbackContext(readText(form, 'context')),
    images,
  }
}
