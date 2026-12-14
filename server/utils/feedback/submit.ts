import { createError } from 'evlog'
import { and, count, eq, gt, isNotNull, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  FEEDBACK_DAILY_MAX,
  FEEDBACK_DAILY_WINDOW_SECONDS,
  FEEDBACK_ERROR_CODES,
  FEEDBACK_MINUTE_WINDOW_SECONDS,
  FEEDBACK_OWNER_EMAILS_PER_HOUR,
  validateFeedbackInput,
} from '#shared/utils/feedback'
import type { FeedbackChannel } from '#shared/utils/feedback'
import type { FeedbackContext } from '~~/server/db/schemas/feedback'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { encodeFeedbackId } from '~~/server/utils/feedback/ids'
import { storeFeedbackImages } from '~~/server/utils/feedback/images'
import type { PreparedFeedbackImage } from '~~/server/utils/feedback/images'
import {
  recordFeedbackRating,
  shipFeedbackRatingEvent,
} from '~~/server/utils/feedback/rating'
import {
  buildFeedbackOwnerEmail,
  buildFeedbackReceiptEmail,
  sendFeedbackEmail,
} from '~~/server/utils/feedback/emails'

export interface SubmitFeedbackInput {
  db: ReturnType<typeof useDb>
  userId: number
  channel: FeedbackChannel
  clientId?: string | null
  clientName?: string | null
  model?: string | null
  rating: number | null
  message: string
  name: string | null
  images?: PreparedFeedbackImage[]
  context?: FeedbackContext | null
  submissionKey?: string | null
  siteUrl: string
  logger: LoggerLike
  now?: Date
}

export interface SubmitFeedbackResult {
  reference: string
  hasMessage: boolean
  hasRating: boolean
  receiptSent: boolean
  imagesStored: number
  imagesFailed: number
  imagesDropped: number
  duplicate: boolean
  retryAfter: number
}

export interface FeedbackLimitState {
  code: typeof FEEDBACK_ERROR_CODES.rateLimited
    | typeof FEEDBACK_ERROR_CODES.dailyCap
  retryAfter: number
}

function toEpochSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000)
}

export function isFeedbackPreviewSite(siteUrl: string): boolean {
  try {
    const host = new URL(siteUrl).hostname

    return host !== 'besidka.com'
  } catch {
    return true
  }
}

/**
 * Which limit refused an insert, and how long until it lets the next one
 * through: the minute window from the newest row, or the day window from
 * the oldest of the last ten.
 */
export async function readFeedbackLimitState(input: {
  db: ReturnType<typeof useDb>
  userId: number
  now: Date
}): Promise<FeedbackLimitState> {
  const nowSeconds = toEpochSeconds(input.now)
  const rows = await input.db.all<{ created_at: number }>(sql`
    select created_at from feedback
    where user_id = ${input.userId}
      and created_at > ${nowSeconds - FEEDBACK_DAILY_WINDOW_SECONDS}
    order by created_at desc
  `)
  const newest = rows[0]?.created_at ?? 0

  if (newest > nowSeconds - FEEDBACK_MINUTE_WINDOW_SECONDS) {
    return {
      code: FEEDBACK_ERROR_CODES.rateLimited,
      retryAfter: Math.max(
        1,
        newest + FEEDBACK_MINUTE_WINDOW_SECONDS - nowSeconds,
      ),
    }
  }

  const oldestCounted = rows[FEEDBACK_DAILY_MAX - 1]?.created_at

  return {
    code: FEEDBACK_ERROR_CODES.dailyCap,
    retryAfter: oldestCounted
      ? Math.max(
        1,
        oldestCounted + FEEDBACK_DAILY_WINDOW_SECONDS - nowSeconds,
      )
      : FEEDBACK_MINUTE_WINDOW_SECONDS,
  }
}

export function createFeedbackLimitError(state: FeedbackLimitState) {
  if (state.code === FEEDBACK_ERROR_CODES.rateLimited) {
    return createError({
      message: 'You sent feedback less than a minute ago.',
      status: 429,
      code: state.code,
      why: 'Feedback can be sent once a minute',
      fix: `Try again in ${state.retryAfter} seconds`,
    })
  }

  return createError({
    message: `You reached today's limit of ${FEEDBACK_DAILY_MAX}.`,
    status: 429,
    code: state.code,
    why: `Feedback can be sent ${FEEDBACK_DAILY_MAX} times a day`,
    fix: 'Try again tomorrow, or write to the support address',
  })
}

/**
 * A cheap early refusal before the request body is read: the limit that
 * would refuse this user now, or null. The real limit is inside the insert.
 */
export async function findFeedbackLimit(input: {
  db: ReturnType<typeof useDb>
  userId: number
  now: Date
}): Promise<FeedbackLimitState | null> {
  const nowSeconds = toEpochSeconds(input.now)
  const rows = await input.db.all<{ created_at: number }>(sql`
    select created_at from feedback
    where user_id = ${input.userId}
      and created_at > ${nowSeconds - FEEDBACK_DAILY_WINDOW_SECONDS}
    order by created_at desc
    limit ${FEEDBACK_DAILY_MAX}
  `)
  const newest = rows[0]?.created_at ?? 0

  if (
    newest > nowSeconds - FEEDBACK_MINUTE_WINDOW_SECONDS
    || rows.length >= FEEDBACK_DAILY_MAX
  ) {
    return readFeedbackLimitState(input)
  }

  return null
}

async function findAccount(
  db: ReturnType<typeof useDb>,
  userId: number,
): Promise<{ email: string | null, name: string | null }> {
  const [user] = await db
    .select({
      email: schema.users.email,
      emailVerified: schema.users.emailVerified,
      name: schema.users.name,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)

  return {
    email: user?.emailVerified && user.email ? user.email : null,
    name: user?.name || null,
  }
}

async function isOwnerHourlyCapReached(
  db: ReturnType<typeof useDb>,
  now: Date,
): Promise<boolean> {
  const [row] = await db
    .select({ total: count() })
    .from(schema.feedback)
    .where(and(
      isNotNull(schema.feedback.ownerNotifiedAt),
      gt(
        schema.feedback.ownerNotifiedAt,
        new Date(now.getTime() - 60 * 60 * 1000),
      ),
    ))

  return (row?.total ?? 0) >= FEEDBACK_OWNER_EMAILS_PER_HOUR
}

async function findDuplicate(
  input: SubmitFeedbackInput,
): Promise<SubmitFeedbackResult | null> {
  if (!input.submissionKey) {
    return null
  }

  const [row] = await input.db
    .select({
      id: schema.feedback.id,
      rating: schema.feedback.rating,
      message: schema.feedback.message,
      images: schema.feedback.images,
      receiptSentAt: schema.feedback.receiptSentAt,
    })
    .from(schema.feedback)
    .where(and(
      eq(schema.feedback.userId, input.userId),
      eq(schema.feedback.submissionKey, input.submissionKey),
    ))
    .limit(1)

  if (!row) {
    return null
  }

  return {
    reference: encodeFeedbackId(row.id),
    hasMessage: Boolean(row.message),
    hasRating: row.rating !== null,
    receiptSent: row.receiptSentAt !== null,
    imagesStored: row.images?.length ?? 0,
    imagesFailed: 0,
    imagesDropped: 0,
    duplicate: true,
    retryAfter: FEEDBACK_MINUTE_WINDOW_SECONDS,
  }
}

/**
 * The one write path for feedback from the web form, MCP and the chat tool
 * (BES-603). Validates the owner's rules, then stores the row with both
 * limits (one a minute, ten a day per account) inside one
 * `INSERT ... SELECT ... WHERE`, which D1 runs atomically, so parallel
 * requests cannot pass. A retry with the same submission key returns the
 * first result. Screenshots go to R2 only with a message. A rating updates
 * the account's current rating and its history and ships an Axiom event with
 * no ids. Feedback with a message emails the support mailbox (at most 30 an
 * hour over all accounts) and sends the user a receipt. Emails and image
 * uploads never fail the submission. Nothing here logs the stars, the text,
 * the name or an email address.
 */
export async function submitFeedback(
  input: SubmitFeedbackInput,
): Promise<SubmitFeedbackResult> {
  const now = input.now ?? new Date()
  const message = input.message.trim()
  const images = input.images ?? []
  const validation = validateFeedbackInput({
    rating: input.rating,
    message,
    imageCount: images.length,
  })
  const log: Record<string, unknown> = {
    operation: 'submit',
    channel: input.channel,
    hasRating: input.rating !== null,
    hasMessage: message.length > 0,
    messageLength: message.length,
    imageCount: images.length,
  }

  if (!validation.ok) {
    input.logger.set({
      attributes: { feedback: { ...log, outcome: 'invalid' } },
    })

    throw createError({
      message: validation.message ?? 'The feedback is not valid.',
      status: 400,
      code: validation.code,
      why: validation.message,
      fix: 'Change the feedback and send it again',
    })
  }

  const duplicate = await findDuplicate(input)

  if (duplicate) {
    input.logger.set({
      attributes: { feedback: { ...log, outcome: 'duplicate' } },
    })

    return duplicate
  }

  const keptImages = validation.dropImages ? [] : images
  const hasMessage = message.length > 0
  const nowSeconds = toEpochSeconds(now)
  const status = hasMessage ? 'open' : 'closed'
  const context = input.context ? JSON.stringify(input.context) : null
  const [inserted] = await input.db.all<{ id: number }>(sql`
    insert into feedback (
      created_at, updated_at, user_id, submission_key, channel, client_id,
      model, rating, message, name, context, status, closed_at
    )
    select
      ${nowSeconds}, ${nowSeconds}, ${input.userId},
      ${input.submissionKey ?? null}, ${input.channel},
      ${input.clientId ?? null}, ${input.model ?? null}, ${input.rating},
      ${hasMessage ? message : null}, ${input.name || null}, ${context},
      ${status}, ${status === 'closed' ? nowSeconds : null}
    where not exists (
      select 1 from feedback
      where user_id = ${input.userId}
        and created_at > ${nowSeconds - FEEDBACK_MINUTE_WINDOW_SECONDS}
    )
    and (
      select count(*) from feedback
      where user_id = ${input.userId}
        and created_at > ${nowSeconds - FEEDBACK_DAILY_WINDOW_SECONDS}
    ) < ${FEEDBACK_DAILY_MAX}
    returning id
  `)

  if (!inserted) {
    const retried = await findDuplicate(input)

    if (retried) {
      return retried
    }

    const state = await readFeedbackLimitState({
      db: input.db,
      userId: input.userId,
      now,
    })

    input.logger.set({
      attributes: {
        feedback: {
          ...log,
          outcome: state.code === FEEDBACK_ERROR_CODES.rateLimited
            ? 'rate-limited'
            : 'daily-cap',
        },
      },
    })

    throw Object.assign(createFeedbackLimitError(state), {
      retryAfter: state.retryAfter,
    })
  }

  const feedbackId = inserted.id
  const reference = encodeFeedbackId(feedbackId)
  let imagesStored = 0
  let imagesFailed = 0

  if (keptImages.length > 0) {
    const stored = await storeFeedbackImages({
      feedbackId,
      images: keptImages,
      logger: input.logger,
    })

    imagesStored = stored.images.length
    imagesFailed = stored.failed
    log.imagesTransformed = stored.transformed

    if (stored.transformSkipped.length > 0) {
      log.transformSkipped = stored.transformSkipped.join(',')
    }

    if (stored.images.length > 0) {
      await input.db
        .update(schema.feedback)
        .set({ images: stored.images })
        .where(eq(schema.feedback.id, feedbackId))
        .run()
    }
  }

  if (input.rating !== null) {
    try {
      const recorded = await recordFeedbackRating({
        db: input.db,
        userId: input.userId,
        rating: input.rating,
        channel: input.channel,
        feedbackId,
        now,
      })

      log.ratingChange = recorded.change

      await shipFeedbackRatingEvent({
        stars: input.rating,
        previousStars: recorded.previousRating,
        change: recorded.change,
        channel: input.channel,
        hasMessage,
        imageCount: imagesStored,
        now,
      })
    } catch (exception) {
      log.ratingError = exceptionMessage(exception)
    }
  }

  let receiptSent = false

  if (hasMessage) {
    const account = await findAccount(input.db, input.userId)
    const channel = {
      channel: input.channel,
      clientName: input.clientName ?? null,
      model: input.model ?? null,
    }
    const updates: {
      receiptSentAt?: Date
      ownerNotifiedAt?: Date
    } = {}

    if (await isOwnerHourlyCapReached(input.db, now)) {
      log.ownerEmail = 'skipped-hourly-cap'
    } else {
      const ownerSent = await sendFeedbackEmail({
        kind: 'owner',
        to: String(useRuntimeConfig().public.supportEmail ?? ''),
        content: buildFeedbackOwnerEmail({
          reference,
          channel,
          rating: input.rating,
          name: input.name || null,
          message,
          imageCount: imagesStored,
          context: input.context ?? null,
          createdAt: now,
          adminUrl: `${input.siteUrl}/admin/feedback?id=${reference}`,
          isPreview: isFeedbackPreviewSite(input.siteUrl),
        }),
        logger: input.logger,
      })

      log.ownerEmail = ownerSent ? 'sent' : 'failed'

      if (ownerSent) {
        updates.ownerNotifiedAt = now
      }
    }

    if (account.email) {
      receiptSent = await sendFeedbackEmail({
        kind: 'receipt',
        to: account.email,
        content: buildFeedbackReceiptEmail({
          channel,
          rating: input.rating,
          message,
          imageCount: imagesStored,
          createdAt: now,
        }),
        logger: input.logger,
      })
      log.receipt = receiptSent ? 'sent' : 'failed'

      if (receiptSent) {
        updates.receiptSentAt = now
      }
    } else {
      log.receipt = 'skipped'
    }

    if (Object.keys(updates).length > 0) {
      await input.db
        .update(schema.feedback)
        .set(updates)
        .where(eq(schema.feedback.id, feedbackId))
        .run()
    }
  } else {
    log.ownerEmail = 'skipped-rating-only'
    log.receipt = 'skipped'
  }

  input.logger.set({
    attributes: {
      feedback: {
        ...log,
        outcome: 'stored',
        feedbackId,
        imagesStored,
        imagesFailed,
        imagesDropped: images.length - keptImages.length,
      },
    },
  })

  return {
    reference,
    hasMessage,
    hasRating: input.rating !== null,
    receiptSent,
    imagesStored,
    imagesFailed,
    imagesDropped: images.length - keptImages.length,
    duplicate: false,
    retryAfter: FEEDBACK_MINUTE_WINDOW_SECONDS,
  }
}

export async function resolveFeedbackAccountName(
  db: ReturnType<typeof useDb>,
  userId: number,
): Promise<string | null> {
  return (await findAccount(db, userId)).name
}
