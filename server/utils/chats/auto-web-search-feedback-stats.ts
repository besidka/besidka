import { desc, eq, gte, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

const RECENT_LIMIT = 50
const DAY_MS = 24 * 60 * 60 * 1000

export interface AutoWebSearchFeedbackCount {
  shouldSearch: number
  fine: number
}

export interface AutoWebSearchFeedbackStats {
  totals: AutoWebSearchFeedbackCount
  byOutcome: Array<AutoWebSearchFeedbackCount & {
    outcome: string
    searched: string
  }>
  byModel: Array<AutoWebSearchFeedbackCount & {
    provider: string
    model: string
    searchProvider: string
  }>
  byDay: Array<AutoWebSearchFeedbackCount & { day: string }>
  recent: Array<{
    userId: number
    chatSlug: string | null
    messageId: string
    verdict: string
    outcome: string
    searched: string
    score: number | null
    provider: string | null
    model: string | null
    searchProvider: string | null
    createdAt: Date
  }>
}

const shouldSearchCount = sql<number>`sum(case when ${
  schema.autoWebSearchFeedback.verdict
} = 'should-search' then 1 else 0 end)`
const fineCount = sql<number>`sum(case when ${
  schema.autoWebSearchFeedback.verdict
} = 'fine' then 1 else 0 end)`

function toCount(row: { shouldSearch: number | null, fine: number | null }) {
  return {
    shouldSearch: Number(row.shouldSearch ?? 0),
    fine: Number(row.fine ?? 0),
  }
}

/**
 * Totals of every answer to "Should it have searched?" for the admin page
 * (BES-548): overall, by outcome and whether a search ran, by provider and
 * model, per day for `days` days, and the latest answers with a link to the
 * chat. Holds ids only, never text.
 */
export async function loadAutoWebSearchFeedbackStats(
  db: DbClient,
  days: number,
): Promise<AutoWebSearchFeedbackStats> {
  const table = schema.autoWebSearchFeedback
  const since = new Date(Date.now() - days * DAY_MS)
  const day = sql<string>`date(${table.createdAt}, 'unixepoch')`
  const [totalsRow] = await db.select({
    shouldSearch: shouldSearchCount,
    fine: fineCount,
  }).from(table)
  const byOutcome = await db.select({
    outcome: table.outcome,
    searched: table.searched,
    shouldSearch: shouldSearchCount,
    fine: fineCount,
  }).from(table).groupBy(table.outcome, table.searched)
  const byModel = await db.select({
    provider: sql<string>`coalesce(${table.provider}, '')`,
    model: sql<string>`coalesce(${table.model}, '')`,
    searchProvider: sql<string>`coalesce(${table.searchProvider}, '')`,
    shouldSearch: shouldSearchCount,
    fine: fineCount,
  }).from(table)
    .groupBy(table.provider, table.model, table.searchProvider)
  const byDay = await db.select({
    day,
    shouldSearch: shouldSearchCount,
    fine: fineCount,
  }).from(table)
    .where(gte(table.createdAt, since))
    .groupBy(day)
    .orderBy(day)
  const recent = await db.select({
    userId: table.userId,
    chatSlug: schema.chats.slug,
    messageId: table.messageId,
    verdict: table.verdict,
    outcome: table.outcome,
    searched: table.searched,
    score: table.score,
    provider: table.provider,
    model: table.model,
    searchProvider: table.searchProvider,
    createdAt: table.createdAt,
  }).from(table)
    .leftJoin(schema.chats, eq(schema.chats.id, table.chatId))
    .orderBy(desc(table.updatedAt))
    .limit(RECENT_LIMIT)

  return {
    totals: toCount(totalsRow ?? { shouldSearch: 0, fine: 0 }),
    byOutcome: byOutcome.map((row) => {
      return { outcome: row.outcome, searched: row.searched, ...toCount(row) }
    }),
    byModel: byModel.map((row) => {
      return {
        provider: row.provider,
        model: row.model,
        searchProvider: row.searchProvider,
        ...toCount(row),
      }
    }),
    byDay: byDay.map((row) => {
      return { day: row.day, ...toCount(row) }
    }),
    recent,
  }
}
