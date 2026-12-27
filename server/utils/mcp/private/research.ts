import type { KVNamespace } from '@cloudflare/workers-types'
import { and, desc, eq, lt } from 'drizzle-orm'
import { createError } from 'evlog'
import type {
  ResearchJobLevel,
  ResearchJobStatus,
} from '#shared/types/research.d'
import type {
  ResearchBudgetCaps,
  ResearchPhase,
  ResearchPreset,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import * as schema from '~~/server/db/schema'
import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  isFeatureActive,
  loadFeatureRules,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { decodeKnowledgeEntityId } from '~~/server/utils/knowledge/access'
import {
  clampMcpLimit,
  createInvalidMcpCursorError,
} from '~~/server/utils/mcp/private/chats'
import { toIsoTimestamp } from '~~/server/utils/mcp/private/text'
import { cancelResearchJob } from '~~/server/utils/research/cancel'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { isInSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

type FeatureKv = Pick<KVNamespace, 'get' | 'put' | 'delete'>

export const MCP_RESEARCH_LIST_DEFAULT_LIMIT = 20
export const MCP_RESEARCH_LIST_MAX_LIMIT = 50
export const MCP_RESEARCH_UNAVAILABLE_MESSAGE
  = 'Research tools are not available for this account'
export const MCP_RESEARCH_STATUSES = [
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const satisfies readonly ResearchJobStatus[]

export interface McpResearchContext {
  db: DbClient
  kv: FeatureKv
  userId: number
  logger: LoggerLike
}

export interface McpResearchListInput {
  status?: ResearchJobStatus
  chatSlug?: string
  limit?: number
  cursor?: string
}

export interface McpResearchJobSummary {
  jobId: string
  chatSlug: string
  chatTitle: string
  /** `custom` runs on any model, `provider` on a hosted research agent. */
  engine: 'custom' | 'provider'
  /** The size of a custom run. */
  preset: ResearchPreset | null
  /** The depth of a hosted run. */
  level: ResearchJobLevel | null
  modelId: string
  gatewayId: string | null
  status: ResearchJobStatus
  startedAt: string | null
  completedAt: string | null
  sources: number | null
  /** The known part of the cost, `null` when no part of it is known. */
  costUsd: number | null
  /** Something had no known price, so the real cost is higher. */
  hasUnknownCost: boolean | null
}

export interface McpResearchProgress {
  phase: ResearchPhase
  sources: number
  searches: number
  pageReads: number
  partsDone: number
  partsPlanned: number
  /** The known part of the cost, `null` when no part of it is known. */
  costUsd: number | null
  /** Something had no known price, so the real cost is higher. */
  hasUnknownCost: boolean
}

export interface McpResearchJob extends McpResearchJobSummary {
  searchProvider: ResearchSearchProvider | null
  caps: ResearchBudgetCaps | null
  costCapUsd: number | null
  progress: McpResearchProgress | null
  error: { message: string, why?: string, fix?: string } | null
  resultMessageId: string | null
}

interface ResearchJobWithChat {
  job: ResearchJobRow
  chatSlug: string
  chatTitle: string | null
}

const { chats, researchJobs } = schema

function createJobNotFoundError() {
  return createError({
    status: 404,
    message: 'Research job not found. Call list_research_jobs to find one.',
  })
}

/**
 * Refuses every research tool while `research.mcp` is off for the user. The
 * tools stay in `tools/list`, which is the same for everyone.
 */
export async function assertMcpResearchAvailable(
  context: McpResearchContext,
): Promise<void> {
  const [rules, userState] = await Promise.all([
    loadFeatureRules(context.kv as KVNamespace, context.db, context.logger),
    loadUserFeatureState(context.db, context.userId),
  ])
  const resolution = await evaluateFeature('research.mcp', {
    rules,
    userState,
    config: getFeatureEvaluationConfig(),
  })

  if (!isFeatureActive('research.mcp', resolution, userState, null)) {
    throw createError({
      message: MCP_RESEARCH_UNAVAILABLE_MESSAGE,
      status: 404,
      why: 'feature_unavailable',
    })
  }
}

function toProgress(
  progress: ResearchJobRow['progress'],
): McpResearchProgress | null {
  if (!progress) {
    return null
  }

  const costUsd = progress.tokenCostUsd + progress.searchCostUsd

  return {
    phase: progress.phase,
    sources: progress.sources,
    searches: progress.searchCalls,
    pageReads: progress.pageReads,
    partsDone: progress.segmentsDone,
    partsPlanned: progress.segmentsPlanned,
    costUsd: costUsd === 0 && progress.hasUnknownCost ? null : costUsd,
    hasUnknownCost: progress.hasUnknownCost,
  }
}

function toSummary(row: ResearchJobWithChat): McpResearchJobSummary {
  const { job } = row
  const isCustom = isCustomResearchJob(job)
  const progress = toProgress(job.progress)

  return {
    jobId: job.id,
    chatSlug: row.chatSlug,
    chatTitle: row.chatTitle ?? '',
    engine: isCustom ? 'custom' : 'provider',
    preset: isCustom ? job.budget?.preset ?? null : null,
    level: isCustom ? null : job.level,
    modelId: job.modelId,
    gatewayId: job.gatewayId,
    status: job.status,
    startedAt: toIsoTimestamp(job.startedAt),
    completedAt: toIsoTimestamp(job.completedAt),
    sources: progress?.sources ?? null,
    costUsd: progress?.costUsd ?? null,
    hasUnknownCost: progress?.hasUnknownCost ?? null,
  }
}

/**
 * Counters, limits and the result of one run. The topic, the plan, the
 * search queries and the addresses of the sources stay out: the report and
 * its sources are in the chat, which `get_chat` reads with its own rules.
 */
function toDetails(row: ResearchJobWithChat): McpResearchJob {
  const { job } = row

  return {
    ...toSummary(row),
    searchProvider: job.searchProvider,
    caps: job.budget?.caps ?? null,
    costCapUsd: job.costCapUsd,
    progress: toProgress(job.progress),
    error: job.error
      ? {
        message: job.error.message,
        ...(job.error.why ? { why: job.error.why } : {}),
        ...(job.error.fix ? { fix: job.error.fix } : {}),
      }
      : null,
    resultMessageId: job.resultMessageId,
  }
}

function selectJobs(db: DbClient) {
  return db
    .select({
      job: researchJobs,
      chatSlug: chats.slug,
      chatTitle: chats.title,
    })
    .from(researchJobs)
    .innerJoin(chats, eq(chats.id, researchJobs.chatId))
}

async function requireOwnedJob(
  context: McpResearchContext,
  jobId: string,
): Promise<ResearchJobWithChat> {
  if (decodeKnowledgeEntityId(jobId) === null) {
    throw createJobNotFoundError()
  }

  const row = await selectJobs(context.db)
    .where(and(
      eq(researchJobs.id, jobId),
      eq(researchJobs.userId, context.userId),
      eq(chats.userId, context.userId),
      isInSpace(chats, null),
    ))
    .get()

  if (!row) {
    throw createJobNotFoundError()
  }

  return row
}

export async function listMcpResearchJobs(
  context: McpResearchContext,
  input: McpResearchListInput,
) {
  await assertMcpResearchAvailable(context)

  const { cursor } = input

  if (cursor && decodeKnowledgeEntityId(cursor) === null) {
    throw createInvalidMcpCursorError()
  }

  const limit = clampMcpLimit(
    input.limit,
    MCP_RESEARCH_LIST_DEFAULT_LIMIT,
    MCP_RESEARCH_LIST_MAX_LIMIT,
  )
  const rows = await selectJobs(context.db)
    .where(and(
      eq(researchJobs.userId, context.userId),
      eq(chats.userId, context.userId),
      isInSpace(chats, null),
      input.status ? eq(researchJobs.status, input.status) : undefined,
      input.chatSlug ? eq(chats.slug, input.chatSlug) : undefined,
      cursor ? lt(researchJobs.id, cursor) : undefined,
    ))
    .orderBy(desc(researchJobs.id))
    .limit(limit)
  const lastRow = rows.at(-1)

  return {
    jobs: rows.map(toSummary),
    nextCursor: rows.length === limit && lastRow ? lastRow.job.id : null,
  }
}

export async function getMcpResearchJob(
  context: McpResearchContext,
  input: { jobId: string },
): Promise<McpResearchJob> {
  await assertMcpResearchAvailable(context)

  const row = await requireOwnedJob(context, input.jobId)
  const { job } = row
  const isLive = isCustomResearchJob(job)
    && ACTIVE_RESEARCH_JOB_STATUSES.includes(job.status)

  if (!isLive) {
    return toDetails(row)
  }

  const { progress } = await readCustomResearchLiveView(context.db, job)

  return toDetails({ ...row, job: { ...job, progress } })
}

export async function cancelMcpResearchJob(
  context: McpResearchContext,
  input: { jobId: string },
): Promise<{ job: McpResearchJob, cancelled: boolean }> {
  await assertMcpResearchAvailable(context)

  const row = await requireOwnedJob(context, input.jobId)
  const { job, cancelled } = await cancelResearchJob(
    context.db,
    row.job,
    context.logger,
  )

  return { job: toDetails({ ...row, job }), cancelled }
}
