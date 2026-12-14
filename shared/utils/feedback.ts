export const FEEDBACK_FLAG = 'feedback'

export const FEEDBACK_MESSAGE_MAX = 4000

export const FEEDBACK_MESSAGE_COUNTER_FROM = 3600

export const FEEDBACK_NAME_MAX = 80

export const FEEDBACK_REPLY_MAX = 4000

export const FEEDBACK_NOTE_MAX = 4000

export const FEEDBACK_IMAGES_MAX = 5

export const FEEDBACK_IMAGE_MAX_BYTES = 3 * 1024 * 1024

export const FEEDBACK_SOURCE_IMAGE_MAX_BYTES = 20 * 1024 * 1024

export const FEEDBACK_IMAGE_MAX_SIDE = 2560

export const FEEDBACK_MAX_REQUEST_BYTES
  = FEEDBACK_IMAGES_MAX * FEEDBACK_IMAGE_MAX_BYTES + 64 * 1024

export const FEEDBACK_MINUTE_WINDOW_SECONDS = 60

export const FEEDBACK_DAILY_WINDOW_SECONDS = 24 * 60 * 60

export const FEEDBACK_DAILY_MAX = 10

export const FEEDBACK_OWNER_EMAILS_PER_HOUR = 30

export const FEEDBACK_TURNSTILE_ACTION = 'feedback'

export const FEEDBACK_ID_PREFIX = 'fb_'

export const FEEDBACK_IMAGE_MEDIA_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const

export type FeedbackImageMediaType = typeof FEEDBACK_IMAGE_MEDIA_TYPES[number]

export const FEEDBACK_WEB_CHANNELS = [
  'help',
  'sidebar',
  'search',
  'chat-panel',
] as const

export const FEEDBACK_CHANNELS = [
  ...FEEDBACK_WEB_CHANNELS,
  'mcp',
  'chat-tool',
] as const

export type FeedbackWebChannel = typeof FEEDBACK_WEB_CHANNELS[number]

export type FeedbackChannel = typeof FEEDBACK_CHANNELS[number]

export const FEEDBACK_STATUSES = ['open', 'closed'] as const

export type FeedbackStatus = typeof FEEDBACK_STATUSES[number]

export const FEEDBACK_REPLY_EMAIL_STATUSES = ['sent', 'failed'] as const

export type FeedbackReplyEmailStatus
  = typeof FEEDBACK_REPLY_EMAIL_STATUSES[number]

/**
 * Plain words for the error code a reply email failed with, shown to the
 * owner under "The email was not sent". The codes come from the Cloudflare
 * Email Sending binding (`E_*`), plus `E_NO_RECIPIENT` from Besidka.
 */
export function describeFeedbackEmailError(code: string | null): string {
  if (!code) {
    return 'The email service refused the message without a reason.'
  }

  if (code === 'E_RECIPIENT_SUPPRESSED') {
    return 'The email service will not deliver to this address: it is on '
      + 'its suppression list, because earlier mail to it bounced or was '
      + 'marked as spam, or its domain cannot receive mail (like '
      + 'example.com).'
  }

  if (code === 'E_RECIPIENT_NOT_ALLOWED') {
    return 'The email service does not allow sending to this address.'
  }

  if (code.startsWith('E_VALIDATION')) {
    return `The email service rejected the message as invalid (${code}).`
  }

  if (code === 'E_RATE_LIMIT_EXCEEDED') {
    return 'The sending limit was reached. Try Send again in a minute.'
  }

  if (code === 'E_DAILY_LIMIT_EXCEEDED') {
    return 'Today\'s sending limit was reached. Try Send again tomorrow.'
  }

  if (code.startsWith('E_SENDER_')) {
    return `The email service refused the sender address (${code}).`
  }

  if (code === 'E_EMAIL_NOT_CONFIGURED') {
    return 'Email is not set up here: the EMAIL binding or a sender '
      + 'address is missing.'
  }

  if (code === 'E_NO_RECIPIENT') {
    return 'The account has no email address.'
  }

  return `The email service refused the message (${code}).`
}

export const FEEDBACK_RATING_CHANGES = [
  'first',
  'up',
  'down',
  'same',
] as const

export type FeedbackRatingChange = typeof FEEDBACK_RATING_CHANGES[number]

export const FEEDBACK_DEVICES = ['desktop', 'tablet', 'phone'] as const

export type FeedbackDevice = typeof FEEDBACK_DEVICES[number]

export const FEEDBACK_STAR_LABELS: Readonly<Record<number, string>> = {
  1: 'Bad',
  2: 'Poor',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
}

export const FEEDBACK_CHANNEL_LABELS: Readonly<
  Record<FeedbackChannel, string>
> = {
  'help': 'Help page',
  'sidebar': 'App (sidebar)',
  'search': 'App (search)',
  'chat-panel': 'App (chat panel)',
  'mcp': 'Connected app (MCP)',
  'chat-tool': 'Chat (Besidka tool)',
}

export const FEEDBACK_ERROR_CODES = {
  empty: 'feedback_empty',
  messageRequired: 'feedback_message_required',
  imagesNeedMessage: 'feedback_images_need_message',
  rateLimited: 'feedback_rate_limited',
  dailyCap: 'feedback_daily_cap',
} as const

export interface FeedbackInput {
  rating: number | null
  message: string
  imageCount: number
}

export interface FeedbackValidationResult {
  ok: boolean
  code?: typeof FEEDBACK_ERROR_CODES[keyof typeof FEEDBACK_ERROR_CODES]
  field?: 'rating' | 'message'
  message?: string
  dropImages: boolean
}

export function isFeedbackImageMediaType(
  value: string,
): value is FeedbackImageMediaType {
  return (FEEDBACK_IMAGE_MEDIA_TYPES as readonly string[]).includes(value)
}

export function isFeedbackWebChannel(
  value: unknown,
): value is FeedbackWebChannel {
  return typeof value === 'string'
    && (FEEDBACK_WEB_CHANNELS as readonly string[]).includes(value)
}

export function isFeedbackRating(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 1
    && value <= 5
}

export function normalizeFeedbackMessage(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function isLowFeedbackRating(rating: number | null): boolean {
  return rating !== null && rating <= 2
}

/**
 * The owner's rules for one submission, shared by the form, the route and
 * the tools: something must be sent, 1 or 2 stars need a message, and
 * screenshots go only with a message. Stars with screenshots but no message
 * are sent as stars alone (`dropImages`), because the form warns about it.
 */
export function validateFeedbackInput(
  input: FeedbackInput,
): FeedbackValidationResult {
  const hasMessage = input.message.trim().length > 0
  const hasRating = input.rating !== null
  const hasImages = input.imageCount > 0

  if (!hasMessage && !hasRating && hasImages) {
    return {
      ok: false,
      code: FEEDBACK_ERROR_CODES.imagesNeedMessage,
      field: 'message',
      message: 'Write a message to send your screenshots.',
      dropImages: false,
    }
  }

  if (!hasMessage && !hasRating) {
    return {
      ok: false,
      code: FEEDBACK_ERROR_CODES.empty,
      field: 'rating',
      message: 'Pick a rating or write a message.',
      dropImages: false,
    }
  }

  if (!hasMessage && isLowFeedbackRating(input.rating)) {
    return {
      ok: false,
      code: FEEDBACK_ERROR_CODES.messageRequired,
      field: 'message',
      message: 'Please tell me what went wrong. A message is required for '
        + '1 or 2 stars.',
      dropImages: false,
    }
  }

  return {
    ok: true,
    dropImages: !hasMessage && hasImages,
  }
}

export function describeFeedbackRatingChange(
  previous: number | null,
  next: number,
): FeedbackRatingChange {
  if (previous === null) {
    return 'first'
  }

  if (next > previous) {
    return 'up'
  }

  if (next < previous) {
    return 'down'
  }

  return 'same'
}

export function formatFeedbackRating(rating: number): string {
  return `${rating} of 5: ${FEEDBACK_STAR_LABELS[rating] ?? ''}`.trim()
}

export function formatFeedbackImageMaxSize(): string {
  return `${FEEDBACK_IMAGE_MAX_BYTES / 1024 / 1024} MB`
}
