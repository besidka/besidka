import { and, asc, eq, inArray, isNotNull, lt, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { FeedbackStoredImage } from '~~/server/db/schemas/feedback'
import { deleteFeedbackImageObjects } from '~~/server/utils/feedback/images'

type DbClient = ReturnType<typeof useDb>

export const FEEDBACK_SCREENSHOT_RETENTION_DAYS_AFTER_CLOSE = 90

export const FEEDBACK_RETENTION_MONTHS = 12

export const FEEDBACK_SWEEP_BATCH_SIZE = 50

export interface FeedbackPurgeResult {
  rows: number
  images: number
}

export interface FeedbackSweepResult {
  screenshotsDeleted: number
  autoClosed: number
  rowsDeleted: number
}

function monthsBefore(date: Date, months: number): Date {
  const cutoff = new Date(date)

  cutoff.setUTCMonth(cutoff.getUTCMonth() - months)

  return cutoff
}

function daysBefore(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 24 * 60 * 60 * 1000)
}

async function deleteFeedbackRowChunk(
  db: DbClient,
  rows: { id: number, images: FeedbackStoredImage[] | null }[],
): Promise<number> {
  const images = await deleteFeedbackImageObjects(rows)
  const ids = rows.map((row) => {
    return row.id
  })

  await db.batch([
    db.delete(schema.feedbackReplies)
      .where(inArray(schema.feedbackReplies.feedbackId, ids)),
    db.update(schema.feedbackRatings)
      .set({ feedbackId: null })
      .where(inArray(schema.feedbackRatings.feedbackId, ids)),
    db.update(schema.feedbackRatingHistory)
      .set({ feedbackId: null })
      .where(inArray(schema.feedbackRatingHistory.feedbackId, ids)),
    db.delete(schema.feedback).where(inArray(schema.feedback.id, ids)),
  ])

  return images
}

/**
 * Deletes feedback rows by id with everything that hangs off them: the
 * screenshots in R2 first (throws on failure, so the caller can retry),
 * then the replies, the rows, and the links from the rating tables. The
 * ratings themselves stay: they belong to the account, not to the row.
 * Works in chunks of `FEEDBACK_SWEEP_BATCH_SIZE` ids, because D1 takes about
 * 100 bound parameters per statement and an account can hold far more rows.
 */
export async function deleteFeedbackRows(
  db: DbClient,
  rows: { id: number, images: FeedbackStoredImage[] | null }[],
): Promise<number> {
  let images = 0

  for (
    let start = 0;
    start < rows.length;
    start += FEEDBACK_SWEEP_BATCH_SIZE
  ) {
    images += await deleteFeedbackRowChunk(
      db,
      rows.slice(start, start + FEEDBACK_SWEEP_BATCH_SIZE),
    )
  }

  return images
}

/**
 * Account deletion (BES-603): the user's feedback rows, screenshots and
 * replies, the current rating and the rating history. Replies the user sent
 * as an admin keep their text but lose the author id. No FK to `users`, so
 * nothing here cascades on its own.
 */
export async function purgeUserFeedback(
  db: DbClient,
  userId: number,
): Promise<FeedbackPurgeResult> {
  const rows = await db
    .select({ id: schema.feedback.id, images: schema.feedback.images })
    .from(schema.feedback)
    .where(eq(schema.feedback.userId, userId))
  const images = await deleteFeedbackRows(db, rows)

  await db.batch([
    db.delete(schema.feedbackRatings)
      .where(eq(schema.feedbackRatings.userId, userId)),
    db.delete(schema.feedbackRatingHistory)
      .where(eq(schema.feedbackRatingHistory.userId, userId)),
    db.update(schema.feedbackReplies)
      .set({ actorUserId: null })
      .where(eq(schema.feedbackReplies.actorUserId, userId)),
  ])

  return { rows: rows.length, images }
}

/**
 * The retention promise of the Privacy Policy, on the hourly cron, at most
 * 50 rows per step so a backlog drains over the next runs:
 * screenshots go 90 days after closing or 12 months after sending, open
 * rows close after 12 months, and closed rows go 12 months after closing.
 * Ratings and the rating history are kept while the account exists.
 */
export async function sweepFeedbackRetention(input: {
  db: DbClient
  now: Date
}): Promise<FeedbackSweepResult> {
  const { db, now } = input
  const yearAgo = monthsBefore(now, FEEDBACK_RETENTION_MONTHS)
  const screenshotCutoff = daysBefore(
    now,
    FEEDBACK_SCREENSHOT_RETENTION_DAYS_AFTER_CLOSE,
  )
  const withScreenshots = await db
    .select({ id: schema.feedback.id, images: schema.feedback.images })
    .from(schema.feedback)
    .where(and(
      isNotNull(schema.feedback.images),
      or(
        and(
          eq(schema.feedback.status, 'closed'),
          lt(schema.feedback.closedAt, screenshotCutoff),
        ),
        lt(schema.feedback.createdAt, yearAgo),
      ),
    ))
    .orderBy(asc(schema.feedback.id))
    .limit(FEEDBACK_SWEEP_BATCH_SIZE)
  let screenshotsDeleted = 0

  if (withScreenshots.length > 0) {
    screenshotsDeleted = await deleteFeedbackImageObjects(withScreenshots)

    await db.update(schema.feedback)
      .set({ images: null, imagesDeletedAt: now })
      .where(inArray(
        schema.feedback.id,
        withScreenshots.map((row) => {
          return row.id
        }),
      ))
  }

  const staleOpen = await db
    .select({ id: schema.feedback.id })
    .from(schema.feedback)
    .where(and(
      eq(schema.feedback.status, 'open'),
      lt(schema.feedback.createdAt, yearAgo),
    ))
    .orderBy(asc(schema.feedback.id))
    .limit(FEEDBACK_SWEEP_BATCH_SIZE)

  if (staleOpen.length > 0) {
    await db.update(schema.feedback)
      .set({ status: 'closed', closedAt: now })
      .where(inArray(
        schema.feedback.id,
        staleOpen.map((row) => {
          return row.id
        }),
      ))
  }

  const expired = await db
    .select({ id: schema.feedback.id, images: schema.feedback.images })
    .from(schema.feedback)
    .where(and(
      eq(schema.feedback.status, 'closed'),
      lt(schema.feedback.closedAt, yearAgo),
    ))
    .orderBy(asc(schema.feedback.id))
    .limit(FEEDBACK_SWEEP_BATCH_SIZE)

  await deleteFeedbackRows(db, expired)

  return {
    screenshotsDeleted,
    autoClosed: staleOpen.length,
    rowsDeleted: expired.length,
  }
}
