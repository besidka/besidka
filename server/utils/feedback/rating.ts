import type { WideEvent } from 'evlog'
import { getEnvironment } from 'evlog'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { describeFeedbackRatingChange } from '#shared/utils/feedback'
import type {
  FeedbackChannel,
  FeedbackRatingChange,
} from '#shared/utils/feedback'
import { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'

export const FEEDBACK_RATING_ACTION = 'feedback_rating'

export interface FeedbackRatingEventInput {
  stars: number
  previousStars: number | null
  change: FeedbackRatingChange
  channel: FeedbackChannel
  hasMessage: boolean
  imageCount: number
  now: Date
}

export function roundDownToHour(now: Date): string {
  const hour = new Date(now.getTime())

  hour.setUTCMinutes(0, 0, 0)

  return hour.toISOString()
}

/**
 * The Axiom event that counts one rating: the stars, the rating it
 * replaced, where it came from and the hour, and nothing that links it to an
 * account or a request (no user id, request id, session, IP or user agent).
 * It is built by hand and shipped on its own, so no request enricher can add
 * those fields.
 */
export function buildFeedbackRatingEvent(
  input: FeedbackRatingEventInput,
): WideEvent {
  return {
    ...getEnvironment(),
    timestamp: roundDownToHour(input.now),
    level: 'info',
    service: 'app',
    action: FEEDBACK_RATING_ACTION,
    message: 'Feedback rating',
    attributes: {
      feedbackRating: {
        stars: input.stars,
        previousStars: input.previousStars,
        change: input.change,
        channel: input.channel,
        hasMessage: input.hasMessage,
        imageCount: input.imageCount,
      },
    },
  } as WideEvent
}

export interface RecordFeedbackRatingResult {
  previousRating: number | null
  change: FeedbackRatingChange
}

/**
 * Sets the account's current rating and adds a row to its rating history
 * with the rating it replaced, so the admin stats can show how opinions
 * move. The history row and the upsert go in one batch.
 */
export async function recordFeedbackRating(input: {
  db: ReturnType<typeof useDb>
  userId: number
  rating: number
  channel: FeedbackChannel
  feedbackId: number
  now: Date
}): Promise<RecordFeedbackRatingResult> {
  const [current] = await input.db
    .select({ rating: schema.feedbackRatings.rating })
    .from(schema.feedbackRatings)
    .where(eq(schema.feedbackRatings.userId, input.userId))
    .limit(1)
  const previousRating = current?.rating ?? null
  const change = describeFeedbackRatingChange(previousRating, input.rating)

  await input.db.batch([
    input.db.insert(schema.feedbackRatingHistory).values({
      createdAt: input.now,
      userId: input.userId,
      rating: input.rating,
      previousRating,
      change,
      channel: input.channel,
      feedbackId: input.feedbackId,
    }),
    input.db
      .insert(schema.feedbackRatings)
      .values({
        userId: input.userId,
        rating: input.rating,
        channel: input.channel,
        feedbackId: input.feedbackId,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .onConflictDoUpdate({
        target: schema.feedbackRatings.userId,
        set: {
          rating: input.rating,
          channel: input.channel,
          feedbackId: input.feedbackId,
          updatedAt: input.now,
        },
      }),
  ])

  return { previousRating, change }
}

export async function shipFeedbackRatingEvent(
  input: FeedbackRatingEventInput,
  shipWideEvent: typeof shipWideEventToAxiom = shipWideEventToAxiom,
): Promise<void> {
  await shipWideEvent(buildFeedbackRatingEvent(input))
}
