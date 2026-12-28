import type { GatewayId } from '#shared/types/gateways.d'
import type { ResolvedMemoryModelSelection } from '#shared/types/memory.d'
import type {
  MemoryBackfillEstimate,
  MemoryBackfillFailureReason,
  MemoryBackfillProgress,
} from '#shared/types/memory-backfill.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import { createError } from 'evlog'
import { MEMORY_LIMITS } from '#shared/utils/memory-policy'
import * as schema from '~~/server/db/schema'
import { keyProviderIdForGateway } from '~~/server/utils/gateways/index'
import {
  getBackfillEstimate,
  invalidateBackfillEstimate,
} from '~~/server/utils/memory/backfill-estimate'
import {
  backfillAfterCursor,
  backfillEligibleChats,
  backfillJobInSpace,
  backfillWindowChats,
  resolveBackfillWindow,
} from '~~/server/utils/memory/backfill-queue'
import type { BackfillWindow } from '~~/server/utils/memory/backfill-queue'
import {
  isTransientMemoryExtractionError,
  memoryExtractionErrorSummary,
} from '~~/server/utils/memory/extract-error'
import { extractChatMemory } from '~~/server/utils/memory/extract'
import { listKeyProviders, spaceKeyScope } from '~~/server/utils/keys/resolver'
import type { UsableKeyProviderId } from '~~/server/utils/keys/resolver'
import { currentLegalConsentCondition } from '~~/server/utils/legal/consent'
import { loadApprovedConsentVersion } from '~~/server/utils/legal/consent-version'
import { MEMORY_EXTRACTION_LIMITS } from '~~/server/utils/memory/extract-limits'
import {
  instantiateMemoryModel,
  resolveMemoryModel,
} from '~~/server/utils/memory/resolve-model'
import type { ResolvedMemoryModel } from '~~/server/utils/memory/resolve-model'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { isMemberOfSpace } from '~~/server/utils/spaces/membership'

type DbClient = ReturnType<typeof useDb>

type MemoryBackfillJobRow = typeof schema.memoryBackfillJobs.$inferSelect

type JobRef = Pick<MemoryBackfillJobRow, 'id' | 'userId'>

type SpaceJobRef = JobRef & Pick<MemoryBackfillJobRow, 'organizationId'>

interface BackfillLogger {
  set: (fields: Record<string, unknown>) => void
}

export const MEMORY_BACKFILL_LIMITS = {
  abortMinFailedChats: 5,
  abortConsecutiveFailedChats: 5,
  spendLimitFactor: 1.5,
  maxChatAttempts: 2,
  keptFinishedJobs: 5,
  interactiveMinChatBudgetMs: 30_000,
  leaseMarginMs: 30_000,
} as const

const UNIQUE_CONSTRAINT_MARKER = 'UNIQUE constraint failed'
const TOKENS_PER_MILLION = 1_000_000

export type MemoryBackfillGateReason
  = 'memory-disabled'
    | 'extraction-disabled'
    | 'space-closed'

export type MemoryBackfillCooldownAction = 'start' | 'drive'

export interface StartBackfillInput {
  userId: number
  /** Null reads personal chats, a number the chats in that organization. */
  spaceId: SpaceId
  db?: DbClient
  logger?: BackfillLogger
  now?: Date
  restart?: boolean
}

export interface AdvanceBackfillInput {
  job: JobRef
  chatsLimit: number
  deadlineMs: number
  isInteractive?: boolean
  db?: DbClient
  logger?: BackfillLogger
}

export interface AdvanceBackfillResult {
  job: MemoryBackfillProgress | null
  chatsProcessed: number
  isBusy: boolean
  isRetryPending: boolean
}

export interface SweepBackfillJobsInput {
  maxRuntimeMs: number
  db?: DbClient
  logger?: BackfillLogger
}

export interface SweepBackfillJobsResult {
  jobs: number
  chats: number
  completed: number
  failed: number
}

function isUniqueConstraintViolation(exception: unknown): boolean {
  let current: unknown = exception

  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    if (current.message.includes(UNIQUE_CONSTRAINT_MARKER)) {
      return true
    }

    current = current.cause
  }

  return false
}

function toProgress(row: MemoryBackfillJobRow): MemoryBackfillProgress {
  const isModelKnown = row.modelId !== null && row.modelSource !== null

  return {
    id: row.id,
    status: row.status,
    startedAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
    totalChats: row.totalChats,
    processedChats: row.processedChats,
    createdEntries: row.createdEntries,
    updatedEntries: row.updatedEntries,
    skippedChats: row.skippedChats,
    failedChats: row.failedChats,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    failureReason: row.failureReason,
    dropped: row.dropped ?? {},
    model: isModelKnown
      ? {
        source: row.modelSource!,
        providerId: row.modelProviderId as SupportedProviderId | null,
        gatewayId: row.modelGatewayId as GatewayId | null,
        modelId: row.modelId!,
      }
      : null,
    estimate: (row.estimate as MemoryBackfillEstimate | null) ?? null,
  }
}

function ownJob(jobId: string, userId: number) {
  return and(
    eq(schema.memoryBackfillJobs.id, jobId),
    eq(schema.memoryBackfillJobs.userId, userId),
  )
}

function ownRunningJob(jobId: string, userId: number) {
  return and(
    ownJob(jobId, userId),
    eq(schema.memoryBackfillJobs.status, 'running'),
  )
}

async function readJob(
  db: DbClient,
  jobId: string,
  userId: number,
): Promise<MemoryBackfillJobRow | null> {
  const [row] = await db
    .select()
    .from(schema.memoryBackfillJobs)
    .where(ownJob(jobId, userId))
    .limit(1)

  return row ?? null
}

/** The person is no member any more, or the organization has no memory. */
async function isSpaceClosed(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
): Promise<boolean> {
  if (spaceId === null) {
    return false
  }

  if (!(await isMemberOfSpace(db, userId, spaceId))) {
    return true
  }

  return isFeatureGroupOff(
    await loadOrganizationPolicy(db, spaceId),
    'memory',
  )
}

async function readBackfillGateReason(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
): Promise<MemoryBackfillGateReason | null> {
  if (await isSpaceClosed(db, userId, spaceId)) {
    return 'space-closed'
  }

  const settings = await db.query.userSettings.findFirst({
    where: { userId },
    columns: {
      memoryEnabled: true,
      memoryExtractionEnabled: true,
    },
  })

  if (settings?.memoryEnabled === false) {
    return 'memory-disabled'
  }

  if (settings?.memoryExtractionEnabled !== true) {
    return 'extraction-disabled'
  }

  return null
}

export async function readBackfillGate(
  userId: number,
  spaceId: SpaceId,
  db: DbClient = useDb(),
): Promise<MemoryBackfillGateReason | null> {
  return await readBackfillGateReason(db, userId, spaceId)
}

function cooldownKey(userId: number, action: MemoryBackfillCooldownAction) {
  return `memory-backfill-${action}:${userId}`
}

/**
 * Per-user rate limit for starting a backfill and for driving one step. KV
 * expiry has a 60 s floor, so the stamp is a timestamp compared against the
 * cooldown rather than a key that expires on its own. Answers 429 inside the
 * window and stamps the key otherwise.
 */
export async function claimBackfillCooldown(input: {
  userId: number
  action: MemoryBackfillCooldownAction
}): Promise<void> {
  const kv = useKV()
  const key = cooldownKey(input.userId, input.action)
  const lastAt = Number(await kv.get(key))
  const cooldownMs = input.action === 'start'
    ? MEMORY_EXTRACTION_LIMITS.backfillStartCooldownSeconds * 1000
    : MEMORY_LIMITS.backfillDriveCooldownMs

  if (Number.isFinite(lastAt) && Date.now() - lastAt < cooldownMs) {
    throw createError({
      message: 'Backfill was requested moments ago',
      status: 429,
      why: 'A backfill request ran less than a few seconds ago.',
      fix: 'Wait a few seconds, then try again.',
    })
  }

  await kv.put(key, String(Date.now()), { expirationTtl: 60 })
}

async function finishJob(
  db: DbClient,
  job: SpaceJobRef,
  status: 'completed' | 'cancelled' | 'failed',
  failureReason?: MemoryBackfillFailureReason,
): Promise<void> {
  await db.update(schema.memoryBackfillJobs)
    .set({
      status,
      finishedAt: new Date(),
      ...(failureReason ? { failureReason } : {}),
    })
    .where(ownRunningJob(job.id, job.userId))
  await invalidateBackfillEstimate(job.userId, job.organizationId)
}

function selectionFromJob(
  job: MemoryBackfillJobRow,
  logger?: BackfillLogger,
): ResolvedMemoryModel | null {
  if (!job.modelId || !job.modelSource) {
    return null
  }

  const estimate = job.estimate as MemoryBackfillEstimate | null
  const selection: ResolvedMemoryModelSelection = {
    scope: 'profile',
    source: job.modelSource,
    providerId: job.modelProviderId as SupportedProviderId | null,
    gatewayId: job.modelGatewayId as GatewayId | null,
    modelId: job.modelId,
    modelName: estimate?.model?.modelName ?? job.modelId,
  }

  return {
    ...selection,
    instantiate: () => {
      return instantiateMemoryModel(
        selection,
        spaceKeyScope(job.userId, job.organizationId, 'memory'),
        logger,
      )
    },
  }
}

async function isStoredModelKeyAvailable(
  db: DbClient,
  job: MemoryBackfillJobRow,
): Promise<boolean> {
  const provider = job.modelGatewayId
    ? keyProviderIdForGateway(job.modelGatewayId as GatewayId)
    : job.modelProviderId

  if (!provider) {
    return false
  }

  const keyProviders = await listKeyProviders({
    db,
    scope: spaceKeyScope(job.userId, job.organizationId, 'memory'),
    providers: [provider as UsableKeyProviderId],
  })

  return keyProviders.has(provider)
}

async function countEligibleChats(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
  window: BackfillWindow,
): Promise<number> {
  const capped = db
    .select({ id: schema.chats.id })
    .from(schema.chats)
    .where(backfillWindowChats(userId, spaceId, window))
    .limit(MEMORY_LIMITS.backfillMaxChats)
    .as('capped_eligible_chats')
  const [row] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(capped)

  return Number(row?.total ?? 0)
}

function remainingChatsUnderCap(job: MemoryBackfillJobRow): number {
  return Math.max(0, MEMORY_LIMITS.backfillMaxChats - job.processedChats)
}

async function selectNextChats(
  db: DbClient,
  job: MemoryBackfillJobRow,
  limit: number,
) {
  const cursor = backfillAfterCursor(
    job.cursorActivityAt && job.cursorChatId
      ? { activityAt: job.cursorActivityAt, chatId: job.cursorChatId }
      : null,
  )

  return await db
    .select({ id: schema.chats.id, activityAt: schema.chats.activityAt })
    .from(schema.chats)
    .where(and(
      backfillEligibleChats(
        job.userId,
        job.organizationId,
        job.createdBefore,
      ),
      cursor,
    ))
    .orderBy(desc(schema.chats.activityAt), desc(schema.chats.id))
    .limit(limit)
}

async function pruneFinishedJobs(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
) {
  const jobs = schema.memoryBackfillJobs
  const kept = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(
      eq(jobs.userId, userId),
      backfillJobInSpace(spaceId),
      ne(jobs.status, 'running'),
    ))
    .orderBy(desc(jobs.createdAt), desc(jobs.id))
    .limit(MEMORY_BACKFILL_LIMITS.keptFinishedJobs)

  if (kept.length < MEMORY_BACKFILL_LIMITS.keptFinishedJobs) {
    return
  }

  await db.delete(jobs).where(and(
    eq(jobs.userId, userId),
    backfillJobInSpace(spaceId),
    ne(jobs.status, 'running'),
    notInArray(jobs.id, kept.map(row => row.id)),
  ))
}

/**
 * Starts the one backfill a user may have running: a pass over at most
 * `MEMORY_LIMITS.backfillMaxChats` account chats, newest first, as
 * `trigger: 'backfill'` extraction. The window comes from
 * `resolveBackfillWindow`: a first run reads the chats that exist now; when
 * the latest finished job stopped before its queue ran out, the new job
 * starts after that job's cursor with the same cutoff, so no chat is paid for
 * twice and older history stays reachable; when the latest job read every
 * past chat, starting is a 409 and no job is created. `restart` (the user's
 * explicit "read all past chats again") always starts a fresh window from
 * the newest chat, under the same chat and token caps. Needs memory on and the
 * automatic-updates opt-in on, resolves the model once (the job stores the
 * choice, so a later settings change never
 * switches models mid-run) and stores the approximate cost estimate, served
 * from the per-user cache when fresh. Chats created afterwards belong to the
 * normal sweep. A second start while one runs is a 409, enforced by the
 * unique running-job index so two requests cannot both win. Only the last few
 * finished jobs of the user are kept. Logs counts and ids only.
 */
export async function startBackfill(
  input: StartBackfillInput,
): Promise<MemoryBackfillProgress> {
  const db = input.db ?? useDb()
  const { userId, spaceId, logger } = input
  const gateReason = await readBackfillGateReason(db, userId, spaceId)

  if (gateReason) {
    throw createError({
      message: 'Backfill needs automatic memory updates',
      status: 409,
      why: 'Past chats are processed only while memory and automatic memory updates are both enabled.',
      fix: 'Turn on memory and automatic memory updates in settings.',
    })
  }

  const selection = await resolveMemoryModel({
    userId,
    organizationId: spaceId,
    scope: 'profile',
    db,
    logger,
  })

  if (!selection) {
    throw createError({
      message: 'No saved API key for a memory model',
      status: 409,
      why: 'Backfill needs an API key for a model that can run memory work.',
      fix: 'Add an API key in your profile or choose a memory model in settings.',
    })
  }

  const window = await resolveBackfillWindow(
    db,
    userId,
    spaceId,
    input.now ?? new Date(),
    { restart: input.restart },
  )

  if (!window) {
    throw createError({
      message: 'All past chats were already read',
      status: 409,
      why: 'The last backfill read every past account chat. Newer chats are added to memory automatically.',
      fix: 'Nothing to do: memory keeps updating from new chats.',
    })
  }

  const { createdBefore } = window
  const totalChats = await countEligibleChats(db, userId, spaceId, window)
  let estimate: MemoryBackfillEstimate | null = null

  try {
    estimate = await getBackfillEstimate({
      userId,
      spaceId,
      selection,
      window,
      db,
    })
  } catch (exception) {
    logger?.set({
      attributes: {
        memoryBackfill: {
          phase: 'estimate',
          error: memoryExtractionErrorSummary(exception),
        },
      },
    })
  }

  const isEmpty = totalChats === 0

  try {
    const [row] = await db.insert(schema.memoryBackfillJobs).values({
      userId,
      organizationId: spaceId,
      status: isEmpty ? 'completed' : 'running',
      finishedAt: isEmpty ? new Date() : null,
      totalChats,
      processedChats: 0,
      createdEntries: 0,
      updatedEntries: 0,
      skippedChats: 0,
      failedChats: 0,
      consecutiveFailures: 0,
      inputTokens: 0,
      outputTokens: 0,
      chatAttempts: 0,
      dropped: {},
      modelSource: selection.source,
      modelProviderId: selection.providerId,
      modelGatewayId: selection.gatewayId,
      modelId: selection.modelId,
      estimate: estimate as unknown as Record<string, unknown> | null,
      createdBefore,
      ...(window.cursor
        ? {
          cursorActivityAt: window.cursor.activityAt,
          cursorChatId: window.cursor.chatId,
        }
        : {}),
    }).returning()

    await invalidateBackfillEstimate(userId, spaceId)

    try {
      await pruneFinishedJobs(db, userId, spaceId)
    } catch (exception) {
      logger?.set({
        attributes: {
          memoryBackfill: {
            phase: 'prune',
            error: memoryExtractionErrorSummary(exception),
          },
        },
      })
    }

    logger?.set({
      attributes: {
        memoryBackfill: {
          phase: 'start',
          jobId: row!.id,
          totalChats,
          modelSource: selection.source,
        },
      },
    })

    return toProgress(row!)
  } catch (exception) {
    if (isUniqueConstraintViolation(exception)) {
      throw createError({
        message: 'A backfill is already running',
        status: 409,
        why: 'Only one backfill can run at a time, in any of your spaces.',
        fix: 'Wait for it to finish or cancel it first.',
      })
    }

    throw exception
  }
}

/** The one running job of the user, in the given space when it is named. */
export async function findRunningBackfill(
  userId: number,
  spaceId: SpaceId | undefined,
  db: DbClient = useDb(),
): Promise<MemoryBackfillJobRow | null> {
  const [row] = await db
    .select()
    .from(schema.memoryBackfillJobs)
    .where(and(
      eq(schema.memoryBackfillJobs.userId, userId),
      spaceId === undefined ? undefined : backfillJobInSpace(spaceId),
      eq(schema.memoryBackfillJobs.status, 'running'),
    ))
    .limit(1)

  return row ?? null
}

/**
 * The user's running job in one space, or else their most recent one there,
 * so a finished run stays readable. `null` when they never started one.
 */
export async function getBackfillProgress(input: {
  userId: number
  spaceId: SpaceId
  db?: DbClient
}): Promise<MemoryBackfillProgress | null> {
  const db = input.db ?? useDb()
  const running = await findRunningBackfill(input.userId, input.spaceId, db)

  if (running) {
    return toProgress(running)
  }

  const [latest] = await db
    .select()
    .from(schema.memoryBackfillJobs)
    .where(and(
      eq(schema.memoryBackfillJobs.userId, input.userId),
      backfillJobInSpace(input.spaceId),
    ))
    .orderBy(
      desc(schema.memoryBackfillJobs.createdAt),
      desc(schema.memoryBackfillJobs.id),
    )
    .limit(1)

  return latest ? toProgress(latest) : null
}

/**
 * Marks the user's running job in one space canceled. Idempotent: with nothing
 * running it changes nothing and returns the latest job as it is.
 */
export async function cancelBackfill(input: {
  userId: number
  spaceId: SpaceId
  db?: DbClient
}): Promise<MemoryBackfillProgress | null> {
  const db = input.db ?? useDb()

  await db.update(schema.memoryBackfillJobs)
    .set({ status: 'cancelled', finishedAt: new Date() })
    .where(and(
      eq(schema.memoryBackfillJobs.userId, input.userId),
      backfillJobInSpace(input.spaceId),
      eq(schema.memoryBackfillJobs.status, 'running'),
    ))

  return await getBackfillProgress({
    userId: input.userId,
    spaceId: input.spaceId,
    db,
  })
}

/**
 * Forgets where earlier backfills of one space stopped: cancels a running job
 * and deletes every job of the user there, so the next backfill starts a fresh
 * window from the newest chat. Used by a memory reset, which empties what those
 * jobs built.
 */
export async function clearBackfillWindow(input: {
  userId: number
  spaceId: SpaceId
  db?: DbClient
}): Promise<void> {
  const db = input.db ?? useDb()

  await cancelBackfill({
    userId: input.userId,
    spaceId: input.spaceId,
    db,
  })
  await db.delete(schema.memoryBackfillJobs)
    .where(and(
      eq(schema.memoryBackfillJobs.userId, input.userId),
      backfillJobInSpace(input.spaceId),
      ne(schema.memoryBackfillJobs.status, 'running'),
    ))
  await invalidateBackfillEstimate(input.userId, input.spaceId)
}

interface RecordedChat {
  created: number
  updated: number
  inputTokens: number
  outputTokens: number
  isSkipped: boolean
  isFailed: boolean
  isTransientFailure: boolean
}

async function recordChat(
  db: DbClient,
  job: JobRef,
  chat: { id: string, activityAt: Date },
  recorded: RecordedChat,
  dropped: Record<string, number>,
): Promise<boolean> {
  const jobs = schema.memoryBackfillJobs
  const rows = await db.update(jobs)
    .set({
      processedChats: sql`${jobs.processedChats} + 1`,
      createdEntries: sql`${jobs.createdEntries} + ${recorded.created}`,
      updatedEntries: sql`${jobs.updatedEntries} + ${recorded.updated}`,
      skippedChats: sql`${jobs.skippedChats} + ${recorded.isSkipped ? 1 : 0}`,
      failedChats: sql`${jobs.failedChats} + ${recorded.isFailed ? 1 : 0}`,
      consecutiveFailures: recorded.isFailed
        ? sql`${jobs.consecutiveFailures} + 1`
        : 0,
      inputTokens: sql`${jobs.inputTokens} + ${recorded.inputTokens}`,
      outputTokens: sql`${jobs.outputTokens} + ${recorded.outputTokens}`,
      dropped,
      cursorActivityAt: chat.activityAt,
      cursorChatId: chat.id,
      retriedChatId: sql`NULL`,
      chatAttempts: 0,
    })
    .where(ownRunningJob(job.id, job.userId))
    .returning({ id: jobs.id })

  return rows.length > 0
}

async function markChatAttempt(
  db: DbClient,
  job: JobRef,
  chatId: string,
  attempt: number,
): Promise<boolean> {
  const rows = await db.update(schema.memoryBackfillJobs)
    .set({ retriedChatId: chatId, chatAttempts: attempt })
    .where(ownRunningJob(job.id, job.userId))
    .returning({ id: schema.memoryBackfillJobs.id })

  return rows.length > 0
}

function addCounts(
  target: Record<string, number>,
  source: Record<string, number | undefined>,
) {
  for (const [key, count] of Object.entries(source)) {
    target[key] = (target[key] ?? 0) + (count ?? 0)
  }
}

function isSpendLimitExceeded(job: MemoryBackfillJobRow): boolean {
  const usedTokens = job.inputTokens + job.outputTokens

  if (usedTokens >= MEMORY_LIMITS.backfillMaxTokens) {
    return true
  }

  const estimate = job.estimate as MemoryBackfillEstimate | null

  if (!estimate) {
    return false
  }

  const factor = MEMORY_BACKFILL_LIMITS.spendLimitFactor
  const price = estimate.pricePerMillion

  if (price && estimate.costUsd !== null && estimate.costUsd > 0) {
    const actualCostUsd = (job.inputTokens * price.input
      + job.outputTokens * price.output) / TOKENS_PER_MILLION

    return actualCostUsd > factor * estimate.costUsd
  }

  const estimatedTokens = estimate.inputTokens + estimate.outputTokens

  return estimatedTokens > 0
    && job.inputTokens + job.outputTokens > factor * estimatedTokens
}

function backfillAbortReason(
  job: MemoryBackfillJobRow,
): MemoryBackfillFailureReason | null {
  const limits = MEMORY_BACKFILL_LIMITS

  if (job.consecutiveFailures >= limits.abortConsecutiveFailedChats) {
    return 'consecutive-failures'
  }

  if (
    job.failedChats >= limits.abortMinFailedChats
    && job.failedChats * 2 > job.processedChats
  ) {
    return 'too-many-failures'
  }

  return isSpendLimitExceeded(job) ? 'spend-limit' : null
}

function clampNumber(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value))
}

interface LeasedAdvanceInput {
  db: DbClient
  job: JobRef
  chatsLimit: number
  deadlineMs: number
  isInteractive: boolean
  logger?: BackfillLogger
}

type ExtractedChat
  = RecordedChat & { kind: 'recorded', dropped: Record<string, number> }

type ExtractOneChatResult
  = ExtractedChat
    | { kind: 'leased' }
    | { kind: 'disabled' }

function skippedChat(): ExtractedChat {
  return {
    kind: 'recorded',
    created: 0,
    updated: 0,
    inputTokens: 0,
    outputTokens: 0,
    isSkipped: true,
    isFailed: false,
    isTransientFailure: false,
    dropped: {},
  }
}

async function extractOneChat(
  db: DbClient,
  job: MemoryBackfillJobRow,
  chat: { id: string },
  selection: ResolvedMemoryModel,
  generationTimeoutMs: number | undefined,
  logger?: BackfillLogger,
): Promise<ExtractOneChatResult> {
  try {
    const outcome = await extractChatMemory({
      chat: { id: chat.id },
      userId: job.userId,
      db,
      logger,
      selection,
      trigger: 'backfill',
      ignoreIdle: true,
      ...(generationTimeoutMs === undefined ? {} : { generationTimeoutMs }),
    })

    if (outcome.status === 'leased') {
      return { kind: 'leased' }
    }

    if (outcome.status === 'skipped' && outcome.reason === 'disabled') {
      return { kind: 'disabled' }
    }

    return {
      kind: 'recorded',
      created: outcome.applied.created,
      updated: outcome.applied.updated,
      inputTokens: outcome.usage.inputTokens,
      outputTokens: outcome.usage.outputTokens,
      isSkipped: outcome.status === 'skipped',
      isFailed: outcome.status === 'failed',
      isTransientFailure: outcome.status === 'failed'
        && outcome.isTransientFailure === true
        && outcome.usage.inputTokens + outcome.usage.outputTokens === 0,
      dropped: outcome.dropped,
    }
  } catch (exception) {
    logger?.set({
      attributes: {
        memoryBackfill: {
          phase: 'extract',
          jobId: job.id,
          chatId: chat.id,
          error: memoryExtractionErrorSummary(exception),
        },
      },
    })

    return {
      kind: 'recorded',
      created: 0,
      updated: 0,
      inputTokens: 0,
      outputTokens: 0,
      isSkipped: false,
      isFailed: true,
      isTransientFailure: isTransientMemoryExtractionError(exception),
      dropped: {},
    }
  }
}

async function finishedStep(
  db: DbClient,
  job: JobRef,
  chatsProcessed: number,
  isRetryPending = false,
): Promise<AdvanceBackfillResult> {
  const fresh = await readJob(db, job.id, job.userId)

  return {
    job: fresh ? toProgress(fresh) : null,
    chatsProcessed,
    isBusy: false,
    isRetryPending,
  }
}

async function advanceLeasedBackfill(
  input: LeasedAdvanceInput,
): Promise<AdvanceBackfillResult> {
  const { db, logger, isInteractive } = input
  const limits = MEMORY_BACKFILL_LIMITS
  const startedAt = Date.now()
  const job = await readJob(db, input.job.id, input.job.userId)

  if (!job || job.status !== 'running') {
    return {
      job: job ? toProgress(job) : null,
      chatsProcessed: 0,
      isBusy: false,
      isRetryPending: false,
    }
  }

  const gateReason = await readBackfillGateReason(
    db,
    job.userId,
    job.organizationId,
  )

  if (gateReason) {
    await finishJob(db, job, 'cancelled')

    return await finishedStep(db, job, 0)
  }

  const selection = selectionFromJob(job, logger)
  const isKeyAvailable = selection
    ? await isStoredModelKeyAvailable(db, job)
    : false

  if (!selection || !isKeyAvailable) {
    await finishJob(db, job, 'failed', 'model-unavailable')

    return await finishedStep(db, job, 0)
  }

  const remainingChats = remainingChatsUnderCap(job)

  if (remainingChats === 0) {
    await finishJob(db, job, 'completed')

    return await finishedStep(db, job, 0)
  }

  const stepLimit = Math.min(input.chatsLimit, remainingChats)
  const nextChats = await selectNextChats(db, job, stepLimit + 1)
  const batch = nextChats.slice(0, stepLimit)
  const dropped: Record<string, number> = { ...(job.dropped ?? {}) }
  let isExhausted = nextChats.length <= stepLimit
    || stepLimit === remainingChats
  let isStopped = false
  let isRetryPending = false
  let chatsProcessed = 0
  let attemptedChatId: string | null = job.retriedChatId
  let attempts = job.chatAttempts

  for (const chat of batch) {
    const remainingMs = input.deadlineMs - (Date.now() - startedAt)
    const hasBudget = isInteractive
      ? remainingMs >= limits.interactiveMinChatBudgetMs
      : remainingMs > 0

    if (!hasBudget) {
      isExhausted = false

      break
    }

    const previousAttempts = attemptedChatId === chat.id ? attempts : 0

    if (previousAttempts >= limits.maxChatAttempts) {
      const isRecorded = await recordChat(
        db,
        job,
        chat,
        skippedChat(),
        dropped,
      )

      if (!isRecorded) {
        isStopped = true

        break
      }

      chatsProcessed += 1

      continue
    }

    attempts = previousAttempts + 1
    attemptedChatId = chat.id

    if (!(await markChatAttempt(db, job, chat.id, attempts))) {
      isStopped = true

      break
    }

    const generationTimeoutMs = isInteractive
      ? clampNumber(
        remainingMs,
        limits.interactiveMinChatBudgetMs,
        MEMORY_EXTRACTION_LIMITS.generationTimeoutMs,
      )
      : undefined
    const outcome = await extractOneChat(
      db,
      job,
      chat,
      selection,
      generationTimeoutMs,
      logger,
    )

    if (outcome.kind === 'disabled') {
      await finishJob(db, job, 'cancelled')
      isStopped = true

      break
    }

    const isRetryableOutcome = outcome.kind === 'leased'
      || outcome.isTransientFailure

    if (isRetryableOutcome && attempts < limits.maxChatAttempts) {
      isExhausted = false
      isRetryPending = true

      break
    }

    const recorded = outcome.kind === 'leased' ? skippedChat() : outcome

    addCounts(dropped, recorded.dropped)

    const isRecorded = await recordChat(db, job, chat, recorded, dropped)

    if (!isRecorded) {
      isStopped = true

      break
    }

    chatsProcessed += 1

    const fresh = await readJob(db, job.id, job.userId)
    const abortReason = fresh ? backfillAbortReason(fresh) : null

    if (!fresh || fresh.status !== 'running') {
      isStopped = true

      break
    }

    if (abortReason) {
      await finishJob(db, job, 'failed', abortReason)
      isStopped = true

      break
    }
  }

  if (!isStopped && isExhausted) {
    await finishJob(db, job, 'completed')
  }

  return await finishedStep(db, job, chatsProcessed, isRetryPending)
}

async function claimJobLease(
  db: DbClient,
  job: JobRef,
  leaseMs: number,
): Promise<Date | null> {
  const jobs = schema.memoryBackfillJobs
  const now = new Date()
  const rows = await db.update(jobs)
    .set({ leaseUntil: new Date(now.getTime() + leaseMs) })
    .where(and(
      ownRunningJob(job.id, job.userId),
      or(isNull(jobs.leaseUntil), lt(jobs.leaseUntil, now)),
    ))
    .returning({ leaseUntil: jobs.leaseUntil })

  return rows[0]?.leaseUntil ?? null
}

async function releaseJobLease(
  db: DbClient,
  job: JobRef,
  claimedUntil: Date,
  logger?: BackfillLogger,
): Promise<void> {
  const jobs = schema.memoryBackfillJobs

  try {
    await db.update(jobs)
      .set({ leaseUntil: null })
      .where(and(
        ownJob(job.id, job.userId),
        eq(jobs.leaseUntil, claimedUntil),
      ))
  } catch (exception) {
    logger?.set({
      attributes: {
        memoryBackfill: {
          phase: 'release-lease',
          jobId: job.id,
          error: memoryExtractionErrorSummary(exception),
        },
      },
    })
  }
}

/**
 * Runs one bounded batch of a backfill job: the next `chatsLimit` chats by
 * the newest-activity keyset cursor, strictly one after the other, each as a
 * `backfill` extraction with the job's stored model. The step claims the job
 * with one atomic conditional UPDATE of `lease_until` (step deadline plus the
 * model timeout plus a margin), so the cron tick and the interactive drive
 * can never step the same job at once; the loser returns `isBusy`, and a
 * dead invocation's claim simply expires. The lease is cleared in `finally`
 * only while it still holds the value this step wrote, so a step that outlived
 * its lease never clears the claim of the step that took the job over.
 * An interactive (request-bound) step gives each chat a model timeout of the
 * remaining step budget clamped to 30-90 s and starts no chat with less than
 * 30 s left; the cron path keeps the background timeout. The chat's attempt
 * is stamped before the model call, so a chat whose invocation died, or whose
 * own lease is held, is retried once and then skipped. The job ends
 * `completed` when the cursor runs out or `backfillMaxChats` chats were
 * processed, `cancelled` when memory or automatic updates were switched off,
 * and `failed` (with a reason) when the stored model's key is gone, five
 * chats failed in a row, more than half of at least five processed chats
 * failed, or the spend limit was hit: the actual tokens cost more than 1.5x
 * the estimate, or reached `backfillMaxTokens`, a ceiling that applies even
 * when no estimate was stored. The abort check runs after every chat, so it
 * also precedes completion. Counters move with atomic increments; the
 * cursor advances only after a chat is recorded.
 */
export async function advanceBackfill(
  input: AdvanceBackfillInput,
): Promise<AdvanceBackfillResult> {
  const db = input.db ?? useDb()
  const isInteractive = input.isInteractive ?? false
  const modelTimeoutMs = isInteractive
    ? MEMORY_EXTRACTION_LIMITS.generationTimeoutMs
    : MEMORY_EXTRACTION_LIMITS.generationTimeoutBackgroundMs
  const leaseMs = input.deadlineMs + modelTimeoutMs
    + MEMORY_BACKFILL_LIMITS.leaseMarginMs
  const claimedUntil = await claimJobLease(db, input.job, leaseMs)

  if (!claimedUntil) {
    const job = await readJob(db, input.job.id, input.job.userId)

    return {
      job: job ? toProgress(job) : null,
      chatsProcessed: 0,
      isBusy: true,
      isRetryPending: false,
    }
  }

  try {
    return await advanceLeasedBackfill({
      db,
      job: input.job,
      chatsLimit: input.chatsLimit,
      deadlineMs: input.deadlineMs,
      isInteractive,
      logger: input.logger,
    })
  } finally {
    await releaseJobLease(db, input.job, claimedUntil, input.logger)
  }
}

interface BackfillJobSlice {
  step: AdvanceBackfillResult | null
  chatsRequested: number
}

async function advanceBackfillSlice(
  db: DbClient,
  job: JobRef,
  chatsRequested: number,
  deadlineMs: number,
  logger?: BackfillLogger,
): Promise<BackfillJobSlice> {
  try {
    const step = await advanceBackfill({
      job,
      chatsLimit: chatsRequested,
      deadlineMs,
      db,
      logger,
    })

    return { step, chatsRequested }
  } catch (exception) {
    logger?.set({
      attributes: {
        memoryBackfill: {
          phase: 'sweep',
          jobId: job.id,
          error: memoryExtractionErrorSummary(exception),
        },
      },
    })

    return { step: null, chatsRequested }
  }
}

function isSliceContinuable(slice: BackfillJobSlice): boolean {
  const { step } = slice

  return !!step
    && !step.isBusy
    && step.job?.status === 'running'
    && step.chatsProcessed >= slice.chatsRequested
}

/**
 * Services running backfill jobs for a cron tick until the runtime budget or
 * the per-tick chat cap is spent. Up to `backfillJobsPerTick` jobs are read,
 * least recently progressed first, and served round-robin in slices of
 * `backfillChatsPerJobSlice` chats, each slice its own leased step, so one
 * long job never starves the others and every job keeps strictly sequential
 * chats. A job leaves the rotation when its lease is held elsewhere, when it
 * finished, or when a slice processed fewer chats than asked (deadline, a
 * leased chat to retry next tick, or the end of its queue). Chats start only
 * while budget is left; a started chat keeps the background model timeout,
 * covered by its lease, so an overrunning tick can delay but never
 * double-step a job. A job that throws is counted as failed for the tick and
 * never stops the loop. Reports counts only.
 */
export async function sweepBackfillJobs(
  input: SweepBackfillJobsInput,
): Promise<SweepBackfillJobsResult> {
  const db = input.db ?? useDb()
  const limits = MEMORY_EXTRACTION_LIMITS
  const startedAt = Date.now()
  const result: SweepBackfillJobsResult = {
    jobs: 0,
    chats: 0,
    completed: 0,
    failed: 0,
  }

  if (input.maxRuntimeMs <= 0) {
    return result
  }

  if (await loadApprovedConsentVersion({ db }) === null) {
    return result
  }

  let rotation: JobRef[] = await db
    .select({
      id: schema.memoryBackfillJobs.id,
      userId: schema.memoryBackfillJobs.userId,
    })
    .from(schema.memoryBackfillJobs)
    .innerJoin(
      schema.userSettings,
      eq(schema.userSettings.userId, schema.memoryBackfillJobs.userId),
    )
    .where(and(
      eq(schema.memoryBackfillJobs.status, 'running'),
      currentLegalConsentCondition(),
    ))
    .orderBy(
      asc(schema.memoryBackfillJobs.updatedAt),
      asc(schema.memoryBackfillJobs.id),
    )
    .limit(limits.backfillJobsPerTick)
  const servicedJobIds = new Set<string>()

  while (rotation.length > 0) {
    const nextRotation: JobRef[] = []

    for (const job of rotation) {
      const remainingMs = input.maxRuntimeMs - (Date.now() - startedAt)
      const remainingChats = limits.backfillChatsPerTick - result.chats

      if (remainingMs <= 0 || remainingChats <= 0) {
        result.jobs = servicedJobIds.size

        return result
      }

      const slice = await advanceBackfillSlice(
        db,
        job,
        Math.min(limits.backfillChatsPerJobSlice, remainingChats),
        remainingMs,
        input.logger,
      )

      if (!slice.step) {
        result.failed += 1

        continue
      }

      if (!slice.step.isBusy) {
        servicedJobIds.add(job.id)
      }

      result.chats += slice.step.chatsProcessed

      if (slice.step.job?.status === 'completed') {
        result.completed += 1
      }

      if (slice.step.job?.status === 'failed') {
        result.failed += 1
      }

      if (isSliceContinuable(slice)) {
        nextRotation.push(job)
      }
    }

    rotation = nextRotation
  }

  result.jobs = servicedJobIds.size

  return result
}
