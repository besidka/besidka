import type { SQL } from 'drizzle-orm'
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import type {
  FeedbackContext,
  FeedbackStoredImage,
} from '~~/server/db/schemas/feedback'
import {
  FEEDBACK_FLAG,
} from '#shared/utils/feedback'
import type {
  FeedbackChannel,
  FeedbackRatingChange,
  FeedbackReplyEmailStatus,
  FeedbackStatus,
} from '#shared/utils/feedback'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import { buildAuditInsert } from '~~/server/utils/features/admin'
import { decodeFeedbackId, encodeFeedbackId } from '~~/server/utils/feedback/ids'
import { deleteFeedbackImageObjects } from '~~/server/utils/feedback/images'
import {
  buildFeedbackReplyEmail,
  describeFeedbackChannelLabel,
  sendFeedbackEmailWithOutcome,
} from '~~/server/utils/feedback/emails'

type DbClient = ReturnType<typeof useDb>

export const FEEDBACK_ADMIN_SORTS = ['newest', 'oldest', 'lowest'] as const

export type FeedbackAdminSort = typeof FEEDBACK_ADMIN_SORTS[number]

export const FEEDBACK_ADMIN_HAS = ['any', 'message', 'images'] as const

export type FeedbackAdminHas = typeof FEEDBACK_ADMIN_HAS[number]

export const FEEDBACK_ADMIN_PREVIEW_LENGTH = 300

const RECENT_CHANGES_LIMIT = 10

const DAY_SECONDS = 24 * 60 * 60

export interface FeedbackAdminAccount {
  id: number
  email: string | null
  name: string | null
  emailVerified: boolean
}

export interface FeedbackAdminListItem {
  id: string
  createdAt: Date
  channel: FeedbackChannel
  channelLabel: string
  rating: number | null
  messagePreview: string | null
  imageCount: number
  status: FeedbackStatus
  name: string | null
  userId: number | null
  account: FeedbackAdminAccount | null
  replyCount: number
}

export interface FeedbackAdminListResult {
  items: FeedbackAdminListItem[]
  total: number
  offset: number
  limit: number
}

export interface FeedbackRatingHistoryEntry {
  createdAt: Date
  rating: number
  previousRating: number | null
  change: FeedbackRatingChange
  channel: FeedbackChannel
  feedbackId: string | null
}

export interface FeedbackAdminReply {
  id: number
  createdAt: Date
  body: string
  emailStatus: FeedbackReplyEmailStatus
}

export interface FeedbackAdminDetail extends FeedbackAdminListItem {
  message: string | null
  images: FeedbackStoredImage[]
  imagesDeletedAt: Date | null
  context: FeedbackContext | null
  model: string | null
  clientName: string | null
  closedAt: Date | null
  adminNote: string | null
  receiptSentAt: Date | null
  ownerNotifiedAt: Date | null
  replies: FeedbackAdminReply[]
  currentRating: number | null
  ratingHistory: FeedbackRatingHistoryEntry[]
  canReply: boolean
  replyBlockedReason: string | null
}

export interface FeedbackChangeCounts {
  first: number
  up: number
  down: number
  same: number
}

export interface FeedbackStats {
  average: number | null
  accounts: number
  perStar: { rating: number, count: number }[]
  last30Days: { count: number, average: number | null }
  open: number
  changes: {
    last30Days: FeedbackChangeCounts
    allTime: FeedbackChangeCounts
    accountsChanged: number
    averageShift: number | null
  }
  transitions: { from: number, to: number, count: number }[]
  recentChanges: {
    createdAt: Date
    from: number
    to: number
    change: FeedbackRatingChange
    channel: FeedbackChannel
    feedbackId: string | null
  }[]
}

function notFound(): never {
  throw createError({
    message: 'Feedback not found',
    status: 404,
    why: 'No feedback has this reference',
  })
}

export function parseFeedbackReference(reference: string): number {
  const id = decodeFeedbackId(reference)

  if (id === null) {
    notFound()
  }

  return id
}

function emptyChangeCounts(): FeedbackChangeCounts {
  return { first: 0, up: 0, down: 0, same: 0 }
}

function toChangeCounts(
  rows: { change: string, total: number }[],
): FeedbackChangeCounts {
  const counts = emptyChangeCounts()

  for (const row of rows) {
    if (row.change in counts) {
      counts[row.change as keyof FeedbackChangeCounts] = Number(row.total)
    }
  }

  return counts
}

function roundAverage(value: unknown): number | null {
  const number = Number(value)

  if (value === null || value === undefined || !Number.isFinite(number)) {
    return null
  }

  return Math.round(number * 10) / 10
}

function toPreview(message: string | null): string | null {
  if (!message) {
    return null
  }

  return message.length > FEEDBACK_ADMIN_PREVIEW_LENGTH
    ? `${message.slice(0, FEEDBACK_ADMIN_PREVIEW_LENGTH).trimEnd()}...`
    : message
}

async function loadAccounts(
  db: DbClient,
  userIds: number[],
): Promise<Map<number, FeedbackAdminAccount>> {
  const accounts = new Map<number, FeedbackAdminAccount>()

  if (userIds.length === 0) {
    return accounts
  }

  const rows = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      emailVerified: schema.users.emailVerified,
    })
    .from(schema.users)
    .where(inArray(schema.users.id, userIds))

  for (const row of rows) {
    accounts.set(row.id, {
      id: row.id,
      email: row.email,
      name: row.name,
      emailVerified: Boolean(row.emailVerified),
    })
  }

  return accounts
}

async function loadClientNames(
  db: DbClient,
  clientIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>()

  if (clientIds.length === 0) {
    return names
  }

  const rows = await db
    .select({
      clientId: schema.oauthClients.clientId,
      name: schema.oauthClients.name,
    })
    .from(schema.oauthClients)
    .where(inArray(schema.oauthClients.clientId, clientIds))

  for (const row of rows) {
    if (row.name) {
      names.set(row.clientId, row.name)
    }
  }

  return names
}

async function loadReplyCounts(
  db: DbClient,
  feedbackIds: number[],
): Promise<Map<number, number>> {
  const counts = new Map<number, number>()

  if (feedbackIds.length === 0) {
    return counts
  }

  const rows = await db
    .select({
      feedbackId: schema.feedbackReplies.feedbackId,
      total: sql<number>`count(*)`,
    })
    .from(schema.feedbackReplies)
    .where(inArray(schema.feedbackReplies.feedbackId, feedbackIds))
    .groupBy(schema.feedbackReplies.feedbackId)

  for (const row of rows) {
    counts.set(row.feedbackId, Number(row.total))
  }

  return counts
}

/**
 * The admin list with filters (status, stars or none, has a message or
 * screenshots, channel) and three sorts. Account emails are read live from
 * `users`, never stored with the feedback.
 */
export async function listFeedbackForAdmin(input: {
  db: DbClient
  status?: FeedbackStatus
  rating?: number | 'none'
  has: FeedbackAdminHas
  channel?: FeedbackChannel
  sort: FeedbackAdminSort
  offset: number
  limit: number
}): Promise<FeedbackAdminListResult> {
  const { db } = input
  const conditions: SQL[] = []

  if (input.status) {
    conditions.push(eq(schema.feedback.status, input.status))
  }

  if (input.rating === 'none') {
    conditions.push(isNull(schema.feedback.rating))
  } else if (typeof input.rating === 'number') {
    conditions.push(eq(schema.feedback.rating, input.rating))
  }

  if (input.has === 'message') {
    conditions.push(isNotNull(schema.feedback.message))
  }

  if (input.has === 'images') {
    conditions.push(isNotNull(schema.feedback.images))
  }

  if (input.channel) {
    conditions.push(eq(schema.feedback.channel, input.channel))
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined
  const order = input.sort === 'oldest'
    ? [asc(schema.feedback.createdAt), asc(schema.feedback.id)]
    : input.sort === 'lowest'
      ? [
        sql`${schema.feedback.rating} is null`,
        asc(schema.feedback.rating),
        desc(schema.feedback.createdAt),
      ]
      : [desc(schema.feedback.createdAt), desc(schema.feedback.id)]
  const [rows, [totalRow]] = await Promise.all([
    db.select({
      id: schema.feedback.id,
      createdAt: schema.feedback.createdAt,
      channel: schema.feedback.channel,
      clientId: schema.feedback.clientId,
      model: schema.feedback.model,
      rating: schema.feedback.rating,
      message: schema.feedback.message,
      images: schema.feedback.images,
      status: schema.feedback.status,
      name: schema.feedback.name,
      userId: schema.feedback.userId,
    })
      .from(schema.feedback)
      .where(where)
      .orderBy(...order)
      .limit(input.limit)
      .offset(input.offset),
    db.select({ total: sql<number>`count(*)` })
      .from(schema.feedback)
      .where(where),
  ])
  const userIds = [...new Set(rows.flatMap((row) => {
    return row.userId === null ? [] : [row.userId]
  }))]
  const clientIds = [...new Set(rows.flatMap((row) => {
    return row.clientId ? [row.clientId] : []
  }))]
  const accounts = await loadAccounts(db, userIds)
  const clientNames = await loadClientNames(db, clientIds)
  const replyCounts = await loadReplyCounts(db, rows.map((row) => {
    return row.id
  }))

  return {
    items: rows.map((row) => {
      return {
        id: encodeFeedbackId(row.id),
        createdAt: row.createdAt,
        channel: row.channel,
        channelLabel: describeFeedbackChannelLabel({
          channel: row.channel,
          clientName: row.clientId ? clientNames.get(row.clientId) : null,
          model: row.model,
        }),
        rating: row.rating,
        messagePreview: toPreview(row.message),
        imageCount: row.images?.length ?? 0,
        status: row.status,
        name: row.name,
        userId: row.userId,
        account: row.userId === null
          ? null
          : accounts.get(row.userId) ?? null,
        replyCount: replyCounts.get(row.id) ?? 0,
      }
    }),
    total: Number(totalRow?.total ?? 0),
    offset: input.offset,
    limit: input.limit,
  }
}

/**
 * The stats header: the current rating per account (one vote each), the
 * last 30 days of rated submissions, the open count, and how opinions
 * change: first ratings, up, down and same, the from-to transitions and
 * the latest changes. Days are UTC.
 */
export async function getFeedbackStatsForAdmin(input: {
  db: DbClient
  now?: Date
}): Promise<FeedbackStats> {
  const { db } = input
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000)
  const since = nowSeconds - 30 * DAY_SECONDS
  const perStarRows = await db.all<{ rating: number, total: number }>(sql`
    select rating, count(*) as total from feedback_ratings group by rating
  `)
  const [last30Row] = await db.all<{ total: number, average: number | null }>(
    sql`
      select count(*) as total, avg(rating) as average from feedback
      where rating is not null and created_at > ${since}
    `,
  )
  const [openRow] = await db.all<{ total: number }>(sql`
    select count(*) as total from feedback where status = 'open'
  `)
  const changesLast30 = await db.all<{ change: string, total: number }>(sql`
    select change, count(*) as total from feedback_rating_history
    where created_at > ${since}
    group by change
  `)
  const changesAllTime = await db.all<{ change: string, total: number }>(sql`
    select change, count(*) as total from feedback_rating_history
    group by change
  `)
  const [shiftRow] = await db.all<{
    accounts: number
    shift: number | null
  }>(sql`
    select count(distinct user_id) as accounts,
      avg(rating - previous_rating) as shift
    from feedback_rating_history
    where change in ('up', 'down')
  `)
  const transitions = await db.all<{
    from_rating: number
    to_rating: number
    total: number
  }>(sql`
    select previous_rating as from_rating, rating as to_rating,
      count(*) as total
    from feedback_rating_history
    where change in ('up', 'down')
    group by previous_rating, rating
    order by total desc, previous_rating, rating
  `)
  const recent = await db
    .select({
      createdAt: schema.feedbackRatingHistory.createdAt,
      previousRating: schema.feedbackRatingHistory.previousRating,
      rating: schema.feedbackRatingHistory.rating,
      change: schema.feedbackRatingHistory.change,
      channel: schema.feedbackRatingHistory.channel,
      feedbackId: schema.feedbackRatingHistory.feedbackId,
    })
    .from(schema.feedbackRatingHistory)
    .where(inArray(schema.feedbackRatingHistory.change, ['up', 'down']))
    .orderBy(
      desc(schema.feedbackRatingHistory.createdAt),
      desc(schema.feedbackRatingHistory.id),
    )
    .limit(RECENT_CHANGES_LIMIT)
  const perStar = [1, 2, 3, 4, 5].map((rating) => {
    const row = perStarRows.find((entry) => {
      return Number(entry.rating) === rating
    })

    return { rating, count: Number(row?.total ?? 0) }
  })
  const accounts = perStar.reduce((sum, entry) => {
    return sum + entry.count
  }, 0)
  const weighted = perStar.reduce((sum, entry) => {
    return sum + entry.rating * entry.count
  }, 0)

  return {
    average: accounts > 0 ? roundAverage(weighted / accounts) : null,
    accounts,
    perStar,
    last30Days: {
      count: Number(last30Row?.total ?? 0),
      average: roundAverage(last30Row?.average),
    },
    open: Number(openRow?.total ?? 0),
    changes: {
      last30Days: toChangeCounts(changesLast30),
      allTime: toChangeCounts(changesAllTime),
      accountsChanged: Number(shiftRow?.accounts ?? 0),
      averageShift: roundAverage(shiftRow?.shift),
    },
    transitions: transitions.map((row) => {
      return {
        from: Number(row.from_rating),
        to: Number(row.to_rating),
        count: Number(row.total),
      }
    }),
    recentChanges: recent.flatMap((row) => {
      if (row.previousRating === null) {
        return []
      }

      return [{
        createdAt: row.createdAt,
        from: row.previousRating,
        to: row.rating,
        change: row.change,
        channel: row.channel,
        feedbackId: row.feedbackId === null
          ? null
          : encodeFeedbackId(row.feedbackId),
      }]
    }),
  }
}

async function loadFeedbackRow(db: DbClient, id: number) {
  const [row] = await db
    .select()
    .from(schema.feedback)
    .where(eq(schema.feedback.id, id))
    .limit(1)

  if (!row) {
    notFound()
  }

  return row
}

function describeReplyBlock(
  row: { userId: number | null },
  account: FeedbackAdminAccount | null,
): string | null {
  if (row.userId === null) {
    return 'This feedback is not linked to an account, so there is no one '
      + 'to reply to.'
  }

  if (!account) {
    return 'This account was deleted.'
  }

  if (!account.email || !account.emailVerified) {
    return 'This account has no verified email address.'
  }

  return null
}

export async function getFeedbackDetailForAdmin(input: {
  db: DbClient
  id: number
}): Promise<FeedbackAdminDetail> {
  const { db } = input
  const row = await loadFeedbackRow(db, input.id)
  const accounts = await loadAccounts(
    db,
    row.userId === null ? [] : [row.userId],
  )
  const account = row.userId === null
    ? null
    : accounts.get(row.userId) ?? null
  const clientNames = await loadClientNames(
    db,
    row.clientId ? [row.clientId] : [],
  )
  const clientName = row.clientId
    ? clientNames.get(row.clientId) ?? null
    : null
  const replies = await db
    .select({
      id: schema.feedbackReplies.id,
      createdAt: schema.feedbackReplies.createdAt,
      body: schema.feedbackReplies.body,
      emailStatus: schema.feedbackReplies.emailStatus,
    })
    .from(schema.feedbackReplies)
    .where(eq(schema.feedbackReplies.feedbackId, row.id))
    .orderBy(
      asc(schema.feedbackReplies.createdAt),
      asc(schema.feedbackReplies.id),
    )
  const [current] = row.userId === null
    ? []
    : await db
      .select({ rating: schema.feedbackRatings.rating })
      .from(schema.feedbackRatings)
      .where(eq(schema.feedbackRatings.userId, row.userId))
      .limit(1)
  const history = row.userId === null
    ? []
    : await db
      .select({
        createdAt: schema.feedbackRatingHistory.createdAt,
        rating: schema.feedbackRatingHistory.rating,
        previousRating: schema.feedbackRatingHistory.previousRating,
        change: schema.feedbackRatingHistory.change,
        channel: schema.feedbackRatingHistory.channel,
        feedbackId: schema.feedbackRatingHistory.feedbackId,
      })
      .from(schema.feedbackRatingHistory)
      .where(eq(schema.feedbackRatingHistory.userId, row.userId))
      .orderBy(
        asc(schema.feedbackRatingHistory.createdAt),
        asc(schema.feedbackRatingHistory.id),
      )
  const replyBlockedReason = describeReplyBlock(row, account)

  return {
    id: encodeFeedbackId(row.id),
    createdAt: row.createdAt,
    channel: row.channel,
    channelLabel: describeFeedbackChannelLabel({
      channel: row.channel,
      clientName,
      model: row.model,
    }),
    rating: row.rating,
    messagePreview: toPreview(row.message),
    message: row.message,
    imageCount: row.images?.length ?? 0,
    images: row.images ?? [],
    imagesDeletedAt: row.imagesDeletedAt,
    status: row.status,
    name: row.name,
    userId: row.userId,
    account,
    replyCount: replies.length,
    context: row.context,
    model: row.model,
    clientName,
    closedAt: row.closedAt,
    adminNote: row.adminNote,
    receiptSentAt: row.receiptSentAt,
    ownerNotifiedAt: row.ownerNotifiedAt,
    replies,
    currentRating: current?.rating ?? null,
    ratingHistory: history.map((entry) => {
      return {
        ...entry,
        feedbackId: entry.feedbackId === null
          ? null
          : encodeFeedbackId(entry.feedbackId),
      }
    }),
    canReply: replyBlockedReason === null,
    replyBlockedReason,
  }
}

function auditSnapshot(row: {
  id: number
  status: FeedbackStatus
}): Record<string, unknown> {
  return { id: encodeFeedbackId(row.id), status: row.status }
}

export interface FeedbackReplyResult {
  replyId: number
  emailStatus: FeedbackReplyEmailStatus
  emailErrorCode: string | null
}

/**
 * Stores a reply first, then emails it from the support address to the
 * verified account email read now. A failed email keeps the reply with
 * `email_status: 'failed'` so the owner can send it again. Optionally
 * closes the feedback. The audit row holds ids and statuses, never text.
 */
export async function replyToFeedback(
  context: FeatureAdminContext,
  input: { id: number, body: string, close: boolean },
): Promise<FeedbackReplyResult> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)
  const accounts = await loadAccounts(
    db,
    row.userId === null ? [] : [row.userId],
  )
  const account = row.userId === null
    ? null
    : accounts.get(row.userId) ?? null
  const blocked = describeReplyBlock(row, account)

  if (blocked || !account?.email) {
    throw createError({
      message: blocked ?? 'There is no one to reply to.',
      status: 409,
      why: 'The reply needs a linked account with a verified email',
    })
  }

  const now = context.now ?? new Date()
  const nextStatus: FeedbackStatus = input.close ? 'closed' : row.status
  const [reply] = await db
    .insert(schema.feedbackReplies)
    .values({
      createdAt: now,
      feedbackId: row.id,
      body: input.body,
      emailStatus: 'failed',
      actorUserId: context.actor.userId,
    })
    .returning({ id: schema.feedbackReplies.id })

  if (!reply) {
    throw createError({
      message: 'The reply was not saved',
      status: 500,
      why: 'The insert returned no row',
    })
  }

  const outcome = await sendFeedbackEmailWithOutcome({
    kind: 'reply',
    to: account.email,
    content: buildFeedbackReplyEmail({
      body: input.body,
      message: row.message,
      createdAt: row.createdAt,
    }),
    logger: context.logger,
  })
  const emailStatus: FeedbackReplyEmailStatus = outcome.sent
    ? 'sent'
    : 'failed'

  await db.batch([
    db.update(schema.feedbackReplies)
      .set({ emailStatus })
      .where(eq(schema.feedbackReplies.id, reply.id)),
    db.update(schema.feedback)
      .set({
        status: nextStatus,
        closedAt: nextStatus === 'closed'
          ? row.closedAt ?? now
          : null,
        updatedAt: now,
      })
      .where(eq(schema.feedback.id, row.id)),
    buildAuditInsert(context, {
      action: 'feedback.reply',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: auditSnapshot(row),
      after: {
        ...auditSnapshot({ id: row.id, status: nextStatus }),
        replyId: reply.id,
        emailStatus,
      },
    }),
  ])

  context.logger.set({
    attributes: {
      feedback: { operation: 'reply', emailStatus, closed: input.close },
    },
  })

  return {
    replyId: reply.id,
    emailStatus,
    emailErrorCode: outcome.code,
  }
}

/**
 * Sends a stored reply again after its email failed.
 */
export async function resendFeedbackReply(
  context: FeatureAdminContext,
  input: { id: number, replyId: number },
): Promise<FeedbackReplyResult> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)
  const [reply] = await db
    .select()
    .from(schema.feedbackReplies)
    .where(and(
      eq(schema.feedbackReplies.id, input.replyId),
      eq(schema.feedbackReplies.feedbackId, row.id),
    ))
    .limit(1)

  if (!reply) {
    throw createError({
      message: 'Reply not found',
      status: 404,
      why: 'No reply with this id belongs to the feedback',
    })
  }

  if (reply.emailStatus === 'sent') {
    return { replyId: reply.id, emailStatus: 'sent', emailErrorCode: null }
  }

  const accounts = await loadAccounts(
    db,
    row.userId === null ? [] : [row.userId],
  )
  const account = row.userId === null
    ? null
    : accounts.get(row.userId) ?? null
  const blocked = describeReplyBlock(row, account)

  if (blocked || !account?.email) {
    throw createError({
      message: blocked ?? 'There is no one to reply to.',
      status: 409,
      why: 'The reply needs a linked account with a verified email',
    })
  }

  const outcome = await sendFeedbackEmailWithOutcome({
    kind: 'reply',
    to: account.email,
    content: buildFeedbackReplyEmail({
      body: reply.body,
      message: row.message,
      createdAt: row.createdAt,
    }),
    logger: context.logger,
  })
  const emailStatus: FeedbackReplyEmailStatus = outcome.sent
    ? 'sent'
    : 'failed'

  await db.batch([
    db.update(schema.feedbackReplies)
      .set({ emailStatus })
      .where(eq(schema.feedbackReplies.id, reply.id)),
    buildAuditInsert(context, {
      action: 'feedback.reply',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: { ...auditSnapshot(row), replyId: reply.id },
      after: { ...auditSnapshot(row), replyId: reply.id, emailStatus },
    }),
  ])

  return {
    replyId: reply.id,
    emailStatus,
    emailErrorCode: outcome.code,
  }
}

export async function setFeedbackStatus(
  context: FeatureAdminContext,
  input: { id: number, status: FeedbackStatus },
): Promise<{ status: FeedbackStatus }> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)

  if (row.status === input.status) {
    return { status: row.status }
  }

  const now = context.now ?? new Date()

  await db.batch([
    db.update(schema.feedback)
      .set({
        status: input.status,
        closedAt: input.status === 'closed' ? now : null,
        updatedAt: now,
      })
      .where(eq(schema.feedback.id, row.id)),
    buildAuditInsert(context, {
      action: input.status === 'closed' ? 'feedback.close' : 'feedback.reopen',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: auditSnapshot(row),
      after: auditSnapshot({ id: row.id, status: input.status }),
    }),
  ])

  return { status: input.status }
}

export async function setFeedbackNote(
  context: FeatureAdminContext,
  input: { id: number, note: string },
): Promise<{ adminNote: string | null }> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)
  const adminNote = input.note.trim() || null

  await db.batch([
    db.update(schema.feedback)
      .set({ adminNote, updatedAt: context.now ?? new Date() })
      .where(eq(schema.feedback.id, row.id)),
    buildAuditInsert(context, {
      action: 'feedback.note',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: { ...auditSnapshot(row), hasNote: Boolean(row.adminNote) },
      after: { ...auditSnapshot(row), hasNote: Boolean(adminNote) },
    }),
  ])

  return { adminNote }
}

export async function deleteFeedbackImagesForAdmin(
  context: FeatureAdminContext,
  input: { id: number },
): Promise<{ deleted: number }> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)
  const images = row.images ?? []

  if (images.length === 0) {
    return { deleted: 0 }
  }

  const deleted = await deleteFeedbackImageObjects([
    { id: row.id, images },
  ])
  const now = context.now ?? new Date()

  await db.batch([
    db.update(schema.feedback)
      .set({ images: null, imagesDeletedAt: now, updatedAt: now })
      .where(eq(schema.feedback.id, row.id)),
    buildAuditInsert(context, {
      action: 'feedback.delete-images',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: { ...auditSnapshot(row), imageCount: images.length },
      after: { ...auditSnapshot(row), imageCount: 0 },
    }),
  ])

  return { deleted }
}

/**
 * Deletes one feedback row for good: the screenshots, the replies, the
 * rating history entries it created, and the row. When the row set the
 * account's current rating, the current rating falls back to the latest
 * remaining entry of the history, or goes when none is left. This is how
 * the owner removes his own test votes and honors a user's request.
 */
export async function deleteFeedbackForAdmin(
  context: FeatureAdminContext,
  input: { id: number },
): Promise<{ deleted: true, ratingRemoved: boolean }> {
  const db = context.db as DbClient
  const row = await loadFeedbackRow(db, input.id)

  await deleteFeedbackImageObjects([{ id: row.id, images: row.images }])

  const [current] = row.userId === null
    ? []
    : await db
      .select({ feedbackId: schema.feedbackRatings.feedbackId })
      .from(schema.feedbackRatings)
      .where(eq(schema.feedbackRatings.userId, row.userId))
      .limit(1)
  const ratingSetByRow = current?.feedbackId === row.id

  await db.batch([
    db.delete(schema.feedbackReplies)
      .where(eq(schema.feedbackReplies.feedbackId, row.id)),
    db.delete(schema.feedbackRatingHistory)
      .where(eq(schema.feedbackRatingHistory.feedbackId, row.id)),
    db.delete(schema.feedback).where(eq(schema.feedback.id, row.id)),
    buildAuditInsert(context, {
      action: 'feedback.delete',
      flag: FEEDBACK_FLAG,
      targetUserId: row.userId,
      before: { ...auditSnapshot(row), ratingSetByRow },
      after: null,
    }),
  ])

  if (ratingSetByRow && row.userId !== null) {
    await restoreCurrentRating(db, row.userId, context.now ?? new Date())
  }

  context.logger.set({
    attributes: {
      feedback: { operation: 'delete', ratingRemoved: ratingSetByRow },
    },
  })

  return { deleted: true, ratingRemoved: ratingSetByRow }
}

async function restoreCurrentRating(
  db: DbClient,
  userId: number,
  now: Date,
): Promise<void> {
  const [latest] = await db
    .select({
      rating: schema.feedbackRatingHistory.rating,
      channel: schema.feedbackRatingHistory.channel,
      feedbackId: schema.feedbackRatingHistory.feedbackId,
    })
    .from(schema.feedbackRatingHistory)
    .where(eq(schema.feedbackRatingHistory.userId, userId))
    .orderBy(
      desc(schema.feedbackRatingHistory.createdAt),
      desc(schema.feedbackRatingHistory.id),
    )
    .limit(1)

  if (!latest) {
    await db.delete(schema.feedbackRatings)
      .where(eq(schema.feedbackRatings.userId, userId))

    return
  }

  await db.update(schema.feedbackRatings)
    .set({
      rating: latest.rating,
      channel: latest.channel,
      feedbackId: latest.feedbackId,
      updatedAt: now,
    })
    .where(eq(schema.feedbackRatings.userId, userId))
}

/**
 * Reads one screenshot for the admin image route. Only names listed in the
 * row are served, so stale objects under a reused id are never shown.
 */
export async function readFeedbackImageForAdmin(input: {
  db: DbClient
  id: number
  name: string
}): Promise<{ body: ReadableStream, type: string, size: number }> {
  const row = await loadFeedbackRow(input.db, input.id)
  const image = (row.images ?? []).find((entry) => {
    return entry.name === input.name
  })

  if (!image) {
    throw createError({
      message: 'Screenshot not found',
      status: 404,
      why: 'The feedback has no screenshot with this name',
    })
  }

  const object = await useFileStorage().get(
    `feedback/${row.id}/${image.name}`,
  )

  if (!object) {
    throw createError({
      message: 'Screenshot not found',
      status: 404,
      why: 'The screenshot is missing from storage',
    })
  }

  return { body: object.body, type: image.type, size: object.size }
}
