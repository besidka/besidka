import {
  index, integer, primaryKey, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  FEEDBACK_CHANNELS,
  FEEDBACK_RATING_CHANGES,
  FEEDBACK_REPLY_EMAIL_STATUSES,
  FEEDBACK_STATUSES,
} from '#shared/utils/feedback'
import type {
  FeedbackDevice,
  FeedbackImageMediaType,
} from '#shared/utils/feedback'
import {
  defaultSchema,
  defaultSchemaCreatedAtOnly,
  defaultSchemaIdOnly,
  defaultSchemaTimestamps,
} from '../../utils/schema'

export interface FeedbackStoredImage {
  name: string
  type: FeedbackImageMediaType
  size: number
}

export interface FeedbackContext {
  path?: string
  device?: FeedbackDevice
  standalone?: boolean
  build?: string
}

/**
 * Feedback and star ratings that signed-in users send to the owner
 * (BES-603), one row per submission. Screenshots live in R2 under
 * `feedback/<id>/`, never in `files`, so they do not count against the
 * user's storage. No FK to `users`: `purgeUserData` deletes the rows, the
 * replies, the ratings and the screenshots. `user_id` is nullable only so
 * that an unlinked option can be added later without a table rebuild.
 */
export const feedback = snakeCase.table(
  'feedback',
  {
    ...defaultSchema,
    userId: integer({ mode: 'number' }),
    submissionKey: text(),
    channel: text({ enum: FEEDBACK_CHANNELS }).notNull(),
    clientId: text(),
    model: text(),
    rating: integer({ mode: 'number' }),
    message: text(),
    name: text(),
    images: text({ mode: 'json' }).$type<FeedbackStoredImage[]>(),
    imagesDeletedAt: integer({ mode: 'timestamp' }),
    context: text({ mode: 'json' }).$type<FeedbackContext>(),
    status: text({ enum: FEEDBACK_STATUSES }).notNull(),
    closedAt: integer({ mode: 'timestamp' }),
    adminNote: text(),
    receiptSentAt: integer({ mode: 'timestamp' }),
    ownerNotifiedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    index('idx_feedback_user_created').on(table.userId, table.createdAt),
    uniqueIndex('uq_feedback_user_submission')
      .on(table.userId, table.submissionKey),
    index('idx_feedback_status_created').on(table.status, table.createdAt),
    index('idx_feedback_closed').on(table.status, table.closedAt),
  ],
)

/**
 * The owner's replies to a feedback row, sent by email from the admin area.
 * No FK: deleted with their feedback row by `purgeUserData`, the admin
 * delete and the retention sweep.
 */
export const feedbackReplies = snakeCase.table(
  'feedback_replies',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    feedbackId: integer({ mode: 'number' }).notNull(),
    body: text().notNull(),
    emailStatus: text({ enum: FEEDBACK_REPLY_EMAIL_STATUSES }).notNull(),
    actorUserId: integer({ mode: 'number' }),
  },
  table => [
    index('idx_feedback_replies_feedback').on(table.feedbackId),
  ],
)

/**
 * The current star rating of each account, so a person counts once in the
 * average and the vote survives the retention of `feedback` rows. No FK to
 * `users`: `purgeUserData` deletes the row.
 */
export const feedbackRatings = snakeCase.table(
  'feedback_ratings',
  {
    userId: integer({ mode: 'number' }).notNull(),
    rating: integer({ mode: 'number' }).notNull(),
    channel: text({ enum: FEEDBACK_CHANNELS }).notNull(),
    feedbackId: integer({ mode: 'number' }),
    ...defaultSchemaTimestamps,
  },
  table => [
    primaryKey({ columns: [table.userId] }),
  ],
)

/**
 * Every rating an account gave, with the rating it replaced, so the owner
 * can see how opinions change over time (better or worse), not only the
 * current rating. No FK to `users`: `purgeUserData` deletes the rows.
 */
export const feedbackRatingHistory = snakeCase.table(
  'feedback_rating_history',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    userId: integer({ mode: 'number' }).notNull(),
    rating: integer({ mode: 'number' }).notNull(),
    previousRating: integer({ mode: 'number' }),
    change: text({ enum: FEEDBACK_RATING_CHANGES }).notNull(),
    channel: text({ enum: FEEDBACK_CHANNELS }).notNull(),
    feedbackId: integer({ mode: 'number' }),
  },
  table => [
    index('idx_feedback_rating_history_user')
      .on(table.userId, table.createdAt),
    index('idx_feedback_rating_history_created').on(table.createdAt),
  ],
)
