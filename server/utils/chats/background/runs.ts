import type {
  BackgroundRunReason,
  BackgroundRunStatus,
  BackgroundRunView,
} from '#shared/types/background-tasks.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import { and, count, eq, inArray } from 'drizzle-orm'
import {
  ACTIVE_BACKGROUND_RUN_STATUSES,
  DEFAULT_BACKGROUND_COST_LIMIT_USD,
} from '#shared/utils/background-tasks'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export type BackgroundRunRow = typeof schema.chatBackgroundRuns.$inferSelect

type BackgroundRunInsert = Omit<
  typeof schema.chatBackgroundRuns.$inferInsert,
  'roundsRun' | 'readyAt'
>

export const MAX_ACTIVE_BACKGROUND_RUNS_PER_USER = 3

const ACTIVE_STATUSES = [...ACTIVE_BACKGROUND_RUN_STATUSES]

/**
 * The known cost of a reply, or null when the price of its model is not
 * known.
 */
export function getUsageCostUsd(
  usage: MessageUsage | null | undefined,
): number | null {
  if (!usage) {
    return null
  }

  const { inputCost, outputCost, totalCost, searchCost = 0 } = usage

  if (totalCost !== undefined) {
    return totalCost + searchCost
  }

  if (inputCost === undefined && outputCost === undefined) {
    return null
  }

  return (inputCost ?? 0) + (outputCost ?? 0) + searchCost
}

export async function findActiveBackgroundRun(
  db: DbClient,
  chatId: string,
): Promise<BackgroundRunRow | null> {
  const row = await db.query.chatBackgroundRuns.findFirst({
    where: { chatId, status: { in: ACTIVE_STATUSES } },
  })

  return row ?? null
}

export async function hasBackgroundRunCapacity(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const [active] = await db.select({ total: count() })
    .from(schema.chatBackgroundRuns)
    .where(and(
      eq(schema.chatBackgroundRuns.userId, userId),
      inArray(schema.chatBackgroundRuns.status, ACTIVE_STATUSES),
    ))

  return (active?.total ?? 0) < MAX_ACTIVE_BACKGROUND_RUNS_PER_USER
}

/**
 * Takes the right to go on without the page. The insert decides: it returns
 * null when Stop already recorded this run, or when the chat has another
 * active one.
 */
export async function insertBackgroundRun(
  db: DbClient,
  values: BackgroundRunInsert,
): Promise<string | null> {
  const [row] = await db.insert(schema.chatBackgroundRuns)
    .values({
      ...values,
      roundsRun: 0,
      readyAt: values.status === 'waiting' ? new Date() : null,
    })
    .onConflictDoNothing()
    .returning({ id: schema.chatBackgroundRuns.id })

  return row?.id ?? null
}

/**
 * Moves a run on only from one of the given states, and with `roundsRun`
 * only while no other call started a round.
 */
export async function updateBackgroundRun(
  db: DbClient,
  id: string,
  from: readonly BackgroundRunStatus[],
  values: Partial<typeof schema.chatBackgroundRuns.$inferInsert>,
  roundsRun?: number,
): Promise<boolean> {
  const updated = await db.update(schema.chatBackgroundRuns)
    .set(values)
    .where(and(
      eq(schema.chatBackgroundRuns.id, id),
      inArray(schema.chatBackgroundRuns.status, [...from]),
      roundsRun === undefined
        ? undefined
        : eq(schema.chatBackgroundRuns.roundsRun, roundsRun),
    ))
    .returning({ id: schema.chatBackgroundRuns.id })

  return updated.length === 1
}

export async function endBackgroundRun(
  db: DbClient,
  id: string,
  end: {
    status: Exclude<BackgroundRunStatus, 'handover' | 'waiting' | 'running'>
    reason?: BackgroundRunReason
    error?: string
  },
): Promise<boolean> {
  return await updateBackgroundRun(db, id, ACTIVE_STATUSES, {
    status: end.status,
    reason: end.reason ?? null,
    error: end.error?.slice(0, 500) ?? null,
    endedAt: new Date(),
  })
}

export async function isBackgroundRunStillActive(
  db: DbClient,
  id: string,
): Promise<boolean> {
  const row = await db.query.chatBackgroundRuns.findFirst({
    where: { id, status: { in: ACTIVE_STATUSES } },
    columns: { id: true },
  })

  return row !== undefined
}

/**
 * Ends the background part of a chat for the Stop button. The row for the
 * stopped page run goes in first: a request that hands the same run over at
 * this moment then finds it taken, and one that was faster is ended by the
 * update. Returns the runs it ended.
 */
export async function stopBackgroundRuns(
  db: DbClient,
  input: { chatId: string, userId: number, pageRunId?: string },
): Promise<BackgroundRunRow[]> {
  const { chatId, userId, pageRunId } = input
  const endedAt = new Date()

  if (pageRunId) {
    await db.insert(schema.chatBackgroundRuns)
      .values({
        chatId,
        userId,
        sourceRunId: pageRunId,
        origin: 'stop',
        status: 'stopped',
        round: 0,
        roundsRun: 0,
        costLimitUsd: DEFAULT_BACKGROUND_COST_LIMIT_USD,
        endedAt,
      })
      .onConflictDoNothing()
  }

  return await db.update(schema.chatBackgroundRuns)
    .set({ status: 'stopped', endedAt })
    .where(and(
      eq(schema.chatBackgroundRuns.chatId, chatId),
      eq(schema.chatBackgroundRuns.userId, userId),
      inArray(schema.chatBackgroundRuns.status, ACTIVE_STATUSES),
    ))
    .returning()
}

/**
 * Lets the page run the next step of the reply itself. It works only while
 * the background part has not started a round.
 */
export async function claimBackgroundRunForPage(
  db: DbClient,
  row: Pick<BackgroundRunRow, 'id' | 'status'>,
): Promise<boolean> {
  return row.status === 'waiting'
    && await updateBackgroundRun(db, row.id, ['waiting'], {
      status: 'claimed',
      endedAt: new Date(),
    })
}

export function toBackgroundRunView(row: BackgroundRunRow): BackgroundRunView {
  return {
    id: row.id,
    status: row.status,
    reason: row.reason,
    messageId: row.messageId,
    round: row.round,
    costLimitUsd: row.costLimitUsd,
    error: row.error,
  }
}

/**
 * The newest run of the chat that the page can show. Rows that only record a
 * Stop, or a round that the page ran itself, say nothing to the user.
 */
export async function findVisibleBackgroundRun(
  db: DbClient,
  chatId: string,
): Promise<BackgroundRunView | null> {
  const row = await db.query.chatBackgroundRuns.findFirst({
    where: {
      chatId,
      origin: { ne: 'stop' },
      status: { ne: 'claimed' },
    },
    orderBy: { createdAt: 'desc', id: 'desc' },
  })

  return row ? toBackgroundRunView(row) : null
}
