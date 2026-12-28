import type { ComplianceBlockedCounts } from '#shared/types/memory.d'
import {
  and,
  asc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import { unionAll } from 'drizzle-orm/sqlite-core'
import * as schema from '~~/server/db/schema'
import { sweepBackfillJobs } from '~~/server/utils/memory/backfill'
import type { SweepBackfillJobsResult } from '~~/server/utils/memory/backfill'
import {
  chatHasUnextractedActivity,
  chatHoldsNoGoogleData,
  chatIsInMemorySpace,
  chatIsMemoryIncluded,
} from '~~/server/utils/memory/chat-memory-filters'
import { projectChatSweepCondition } from '~~/server/utils/memory/project-auto-update'
import { recordBlockedCounts } from '~~/server/utils/memory/compliance'
import { memoryExtractionErrorSummary } from '~~/server/utils/memory/extract-error'
import { extractChatMemory } from '~~/server/utils/memory/extract'
import { currentLegalConsentCondition } from '~~/server/utils/legal/consent'
import { loadApprovedConsentVersion } from '~~/server/utils/legal/consent-version'
import {
  MEMORY_EXTRACTION_LIMITS,
  MEMORY_EXTRACTION_WAITING_FOR_TEXT_FAILURES,
} from '~~/server/utils/memory/extract-limits'
import type { ResolvedMemoryModel } from '~~/server/utils/memory/resolve-model'
import {
  joinsProjectOfChat,
  joinsStateOfChat,
} from '~~/server/utils/projects/memory-state'
import {
  isSweepPassSettling,
  settleProjectMemoryAfterSweepPass,
} from '~~/server/utils/projects/memory-sweep-settle'

type DbClient = ReturnType<typeof useDb>

export interface SweepMemoryExtractionInput {
  batchSize: number
  maxRuntimeMs: number
  logger?: { set: (fields: Record<string, unknown>) => void }
  db?: DbClient
  now?: Date
  isBackfillEnabled?: boolean
}

export interface SweepMemoryExtractionModelCount {
  source: string | null
  providerId: string | null
  gatewayId: string | null
  modelId: string | null
  chats: number
}

export interface SweepMemoryExtractionResult {
  selectedCount: number
  extractedCount: number
  skippedCount: number
  failedCount: number
  erroredCount: number
  leasedCount: number
  runtimeMs: number
  opsApplied: { created: number, updated: number, deleted: number }
  opsDropped: Record<string, number>
  models: SweepMemoryExtractionModelCount[]
  backfill: SweepBackfillJobsResult
}

interface SelectedChat {
  id: string
  userId: number
}

function attemptCondition(now: Date) {
  const limits = MEMORY_EXTRACTION_LIMITS
  const backoffCutoff = new Date(now.getTime() - limits.attemptBackoffMs)
  const attemptedAt = schema.chats.memoryExtractionAttemptedAt
  const failures = schema.chats.memoryExtractionFailures
  const hasActivitySinceAttempt = gt(schema.chats.activityAt, attemptedAt)

  return or(
    isNull(attemptedAt),
    and(isNull(failures), lt(attemptedAt, backoffCutoff)),
    and(
      eq(failures, MEMORY_EXTRACTION_WAITING_FOR_TEXT_FAILURES),
      hasActivitySinceAttempt,
    ),
    and(
      gt(failures, MEMORY_EXTRACTION_WAITING_FOR_TEXT_FAILURES),
      lt(attemptedAt, backoffCutoff),
      or(lt(failures, limits.maxFailures), hasActivitySinceAttempt),
    ),
  )
}

function projectChatIsDirty() {
  return or(
    isNull(schema.chats.projectMemorySummaryUpdatedAt),
    lt(
      schema.chats.projectMemorySummaryUpdatedAt,
      schema.chats.activityAt,
    ),
  )
}

const rankedColumns = {
  id: schema.chats.id,
  userId: schema.chats.userId,
  attemptedAt: schema.chats.memoryExtractionAttemptedAt,
  activityAt: schema.chats.activityAt,
  userRank: sql<number>`row_number() over (partition by ${schema.chats.userId} order by coalesce(${schema.chats.memoryExtractionAttemptedAt}, 0), ${schema.chats.activityAt})`.mapWith(Number).as('user_rank'),
}

function memoryIsNotOff() {
  return or(
    isNull(schema.userSettings.memoryEnabled),
    eq(schema.userSettings.memoryEnabled, true),
  )
}

function dueChatsOfExtractionOptedInUsers(
  db: DbClient,
  idleCutoff: Date,
  now: Date,
) {
  const isExtractionOptedIn
    = sql`${schema.userSettings.memoryExtractionEnabled} = 1`
  const enabledAtOrZero = sql`coalesce(${schema.userSettings.memoryExtractionEnabledAt}, 0)`

  return db
    .select(rankedColumns)
    .from(schema.userSettings)
    .crossJoin(schema.chats)
    .leftJoin(schema.projects, joinsProjectOfChat())
    .leftJoin(schema.projectStates, joinsStateOfChat())
    .where(and(
      eq(schema.chats.userId, schema.userSettings.userId),
      isExtractionOptedIn,
      currentLegalConsentCondition(),
      memoryIsNotOff(),
      lte(schema.chats.activityAt, idleCutoff),
      gt(schema.chats.activityAt, enabledAtOrZero),
      chatIsMemoryIncluded(),
      chatHoldsNoGoogleData(),
      chatIsInMemorySpace(),
      chatHasUnextractedActivity(),
      or(
        and(
          isNull(schema.chats.projectId),
          or(
            isNull(schema.chats.memoryExtractedAt),
            lt(schema.chats.memoryExtractedAt, schema.chats.activityAt),
          ),
        ),
        and(
          isNotNull(schema.chats.projectId),
          isNotNull(schema.projects.id),
          projectChatSweepCondition(),
          projectChatIsDirty(),
        ),
      ),
      attemptCondition(now),
    ))
}

function dueChatsOfProjectsOptedInOnTheirOwn(
  db: DbClient,
  idleCutoff: Date,
  now: Date,
) {
  return db
    .select(rankedColumns)
    .from(schema.projects)
    .crossJoin(schema.chats)
    .crossJoin(schema.userSettings)
    .leftJoin(schema.projectStates, joinsStateOfChat())
    .where(and(
      eq(schema.chats.projectId, schema.projects.id),
      eq(schema.chats.userId, schema.projects.userId),
      eq(schema.userSettings.userId, schema.projects.userId),
      eq(schema.projects.memoryAutoUpdate, 'on'),
      sql`coalesce(${schema.userSettings.memoryExtractionEnabled}, 0) != 1`,
      currentLegalConsentCondition(),
      memoryIsNotOff(),
      lte(schema.chats.activityAt, idleCutoff),
      gt(schema.chats.activityAt, schema.projects.memoryAutoUpdateEnabledAt),
      chatIsMemoryIncluded(),
      chatHoldsNoGoogleData(),
      chatIsInMemorySpace(),
      chatHasUnextractedActivity(),
      projectChatSweepCondition(),
      projectChatIsDirty(),
      attemptCondition(now),
    ))
}

/**
 * The same for a project of a colleague that the person set to `on` for their
 * own notes: it starts from `project_states` (BES-824).
 */
function dueChatsOfSharedProjectsOptedIn(
  db: DbClient,
  idleCutoff: Date,
  now: Date,
) {
  const { chats, projects, projectStates, userSettings } = schema

  return db
    .select(rankedColumns)
    .from(projectStates)
    .crossJoin(chats)
    .crossJoin(userSettings)
    .innerJoin(projects, joinsProjectOfChat())
    .where(and(
      eq(chats.projectId, projectStates.projectId),
      eq(chats.userId, projectStates.userId),
      eq(userSettings.userId, projectStates.userId),
      ne(projects.userId, projectStates.userId),
      eq(projectStates.memoryAutoUpdate, 'on'),
      sql`coalesce(${userSettings.memoryExtractionEnabled}, 0) != 1`,
      currentLegalConsentCondition(),
      memoryIsNotOff(),
      lte(chats.activityAt, idleCutoff),
      gt(chats.activityAt, projectStates.memoryAutoUpdateEnabledAt),
      chatIsMemoryIncluded(),
      chatHoldsNoGoogleData(),
      chatIsInMemorySpace(),
      chatHasUnextractedActivity(),
      projectChatSweepCondition(),
      projectChatIsDirty(),
      attemptCondition(now),
    ))
}

/**
 * Three disjoint arms, ranked per user so the per-user cap applies in SQL. The
 * extraction arm is the account opt-in: users with the switch on, account
 * chats and the project chats their projects allow. The override arm covers
 * users with the switch off who set a project to `on`: it is driven from those
 * projects (a `CROSS JOIN` pins that order), so nothing is read for anybody
 * else. The last arm is the same for projects that a colleague shared. A user
 * of the last two can be in both, and `selectDueChats` keeps their cap.
 */
export function buildDueChatsQuery(
  db: DbClient,
  batchSize: number,
  now: Date,
) {
  const limits = MEMORY_EXTRACTION_LIMITS
  const idleCutoff = new Date(now.getTime() - limits.idleMs)
  const poolSize = batchSize * limits.poolMultiplier
  const ranked = unionAll(
    dueChatsOfExtractionOptedInUsers(db, idleCutoff, now),
    dueChatsOfProjectsOptedInOnTheirOwn(db, idleCutoff, now),
    dueChatsOfSharedProjectsOptedIn(db, idleCutoff, now),
  ).as('ranked_due_chats')

  return db
    .select({ id: ranked.id, userId: ranked.userId })
    .from(ranked)
    .where(lte(ranked.userRank, limits.perUserCapPerTick))
    .orderBy(
      sql`coalesce(${ranked.attemptedAt}, 0)`,
      asc(ranked.activityAt),
    )
    .limit(poolSize)
}

async function selectDueChats(
  db: DbClient,
  batchSize: number,
  now: Date,
): Promise<SelectedChat[]> {
  const limits = MEMORY_EXTRACTION_LIMITS
  const rows = await buildDueChatsQuery(db, batchSize, now)

  const perUserCounts = new Map<number, number>()
  const selected: SelectedChat[] = []

  for (const row of rows) {
    if (selected.length >= batchSize) {
      break
    }

    const userCount = perUserCounts.get(row.userId) ?? 0

    if (userCount >= limits.perUserCapPerTick) {
      continue
    }

    perUserCounts.set(row.userId, userCount + 1)
    selected.push({ id: row.id, userId: row.userId })
  }

  return selected
}

async function memoryExtractionMarkAttemptFailed(
  db: DbClient,
  chat: SelectedChat,
  now: Date,
) {
  try {
    await db.update(schema.chats)
      .set({
        memoryExtractionAttemptedAt: now,
        memoryExtractionFailures:
          sql`coalesce(${schema.chats.memoryExtractionFailures}, 0) + 1`,
      })
      .where(and(
        eq(schema.chats.id, chat.id),
        eq(schema.chats.userId, chat.userId),
      ))
  } catch {
    return
  }
}

async function settleProjectMemory(
  db: DbClient,
  chat: SelectedChat,
  passStartedAt: Date,
  logger: SweepMemoryExtractionInput['logger'],
) {
  try {
    await settleProjectMemoryAfterSweepPass({
      chatId: chat.id,
      userId: chat.userId,
      passStartedAt,
      db,
    })
  } catch (exception) {
    logger?.set({
      attributes: {
        memoryExtractionSweep: {
          phase: 'settle',
          chatId: chat.id,
          ...memoryExtractionErrorSummary(exception),
        },
      },
    })
  }
}

function addCounts(
  target: Record<string, number>,
  source: Record<string, number | undefined>,
) {
  for (const [key, count] of Object.entries(source)) {
    target[key] = (target[key] ?? 0) + (count ?? 0)
  }
}

/**
 * Picks due chats and extracts them one after the other until the batch or the
 * runtime budget is spent. Selection (`buildDueChatsQuery`) has three arms. The
 * first starts from the users who opted in (`memory_extraction_enabled` on,
 * `memory_enabled` null or true) through a partial index and reaches their
 * chats through the partial index `idx_chats_memory_due` (dirty chats not
 * excluded from memory). The join is a `CROSS JOIN` on purpose: it pins
 * `user_settings` as the outer loop, which SQLite otherwise flips into a scan
 * of every user's due chats. Account chats need the opt-in and are due when
 * idle and dirty on `memory_extracted_at`; project chats follow
 * `projectChatSweepCondition` (a project that the owner of the chat can open,
 * not disabled for them, the project's automatic-update setting and the
 * applicable cut-over) and are dirty on the project watermark. The second arm
 * is for users with the switch off who set a project to `on`: it starts from
 * those projects and only ever returns chats of such projects, so nothing is
 * read while nobody has opted in. The third does the same for projects that a
 * colleague shared with the user. A chat is due when it was never attempted, or
 * crashed outside the attempt backoff, or waits for more user text and has new
 * activity, or failed outside the backoff and under the failure cap unless new
 * activity lifted it. At most `perUserCapPerTick` chats per user. A chat that
 * throws never stops the loop. Afterwards it services running backfill jobs
 * inside whatever runtime budget is left (see `sweepBackfillJobs`), unless
 * `isBackfillEnabled` is false (the backfill kill switch). Reports counts only.
 */
export async function sweepMemoryExtraction(
  input: SweepMemoryExtractionInput,
): Promise<SweepMemoryExtractionResult> {
  const logger = input.logger
  const db = input.db ?? useDb()
  const startedAt = Date.now()
  const now = input.now ?? new Date()
  const isConsentVersionKnown
    = await loadApprovedConsentVersion({ db }) !== null
  const chats = isConsentVersionKnown
    ? await selectDueChats(db, Math.max(input.batchSize, 1), now)
    : []
  const resolveCache = new Map<string, ResolvedMemoryModel>()
  const result: SweepMemoryExtractionResult = {
    selectedCount: chats.length,
    extractedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    erroredCount: 0,
    leasedCount: 0,
    runtimeMs: 0,
    opsApplied: { created: 0, updated: 0, deleted: 0 },
    opsDropped: {},
    models: [],
    backfill: { jobs: 0, chats: 0, completed: 0, failed: 0 },
  }
  const blocked: ComplianceBlockedCounts = {}
  const modelCounts = new Map<string, SweepMemoryExtractionModelCount>()
  let processedCount = 0
  let messages = 0
  let userChars = 0
  let proposed = 0
  let inputTokens = 0
  let outputTokens = 0

  for (const chat of chats) {
    if (Date.now() - startedAt >= input.maxRuntimeMs) {
      break
    }

    const passStartedAt = input.now ?? new Date()

    try {
      const outcome = await extractChatMemory({
        chat,
        userId: chat.userId,
        db,
        logger,
        resolveCache,
        now: input.now,
      })

      if (outcome.status === 'leased') {
        result.leasedCount += 1

        continue
      }

      processedCount += 1
      messages += outcome.messages
      userChars += outcome.userChars
      proposed += outcome.proposed
      inputTokens += outcome.usage.inputTokens
      outputTokens += outcome.usage.outputTokens
      addCounts(blocked, outcome.blocked)
      addCounts(result.opsDropped, outcome.dropped)
      result.opsApplied.created += outcome.applied.created
      result.opsApplied.updated += outcome.applied.updated
      result.opsApplied.deleted += outcome.applied.deleted

      if (outcome.status === 'extracted') {
        result.extractedCount += 1
      } else if (outcome.status === 'skipped') {
        result.skippedCount += 1
      } else {
        result.failedCount += 1
      }

      if (isSweepPassSettling(outcome)) {
        await settleProjectMemory(db, chat, passStartedAt, logger)
      }

      if (outcome.model?.modelId) {
        const key = [
          outcome.model.source,
          outcome.model.providerId,
          outcome.model.gatewayId,
          outcome.model.modelId,
        ].join('|')
        const entry = modelCounts.get(key) ?? {
          source: outcome.model.source,
          providerId: outcome.model.providerId,
          gatewayId: outcome.model.gatewayId,
          modelId: outcome.model.modelId,
          chats: 0,
        }

        entry.chats += 1
        modelCounts.set(key, entry)
      }
    } catch (exception) {
      result.erroredCount += 1
      logger?.set({
        attributes: {
          memoryExtractionSweep: {
            phase: 'extract',
            chatId: chat.id,
            ...memoryExtractionErrorSummary(exception),
          },
        },
      })
      await memoryExtractionMarkAttemptFailed(db, chat, now)
    }
  }

  if (input.isBackfillEnabled ?? true) {
    try {
      result.backfill = await sweepBackfillJobs({
        maxRuntimeMs: input.maxRuntimeMs - (Date.now() - startedAt),
        db,
        logger,
      })
    } catch (exception) {
      logger?.set({
        attributes: {
          memoryExtractionSweep: {
            phase: 'backfill',
            ...memoryExtractionErrorSummary(exception),
          },
        },
      })
    }
  }

  result.models = [...modelCounts.values()]
  result.runtimeMs = Date.now() - startedAt

  if (logger) {
    recordBlockedCounts(blocked, logger, 'extraction')
    logger.set({
      attributes: {
        memoryExtraction: {
          chatsProcessed: processedCount,
          messages,
          userChars,
          ops: {
            proposed,
            applied: result.opsApplied,
            dropped: result.opsDropped,
          },
          models: result.models,
          usage: { inputTokens, outputTokens },
        },
      },
    })

    if (result.backfill.jobs > 0) {
      logger.set({ attributes: { memoryBackfillSweep: result.backfill } })
    }
  }

  return result
}
