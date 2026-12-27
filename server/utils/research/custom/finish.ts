import { and, eq, inArray, isNull } from 'drizzle-orm'
import { ulid } from 'ulid'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ResearchMetadata } from '#shared/types/research.d'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VapidKeys } from '~~/server/utils/push'
import type {
  ResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import type {
  ResearchJobRow,
} from '~~/server/utils/research/custom/job'
import type {
  ResearchOutcome,
  ResearchReport,
  ResearchStepRow,
} from '~~/server/utils/research/custom/types.d'
import { isSearchProvider } from '#shared/utils/search-provider'
import * as schema from '~~/server/db/schema'
import { insertMessageWithPublicId } from '~~/server/utils/chats/insert-message'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { getKnownResearchCostUsd } from '~~/server/utils/research/custom/budget'
import {
  getResearchSegmentIndex,
} from '~~/server/utils/research/custom/step-names'
import { readResearchSteps } from '~~/server/utils/research/custom/steps'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import {
  buildResearchAssistantParts,
  notifyResearchReady,
} from '~~/server/utils/research/report-message'
import { logResearchRun } from '~~/server/utils/research/run-log'
import { clampResearchTrace } from '~~/server/utils/research/trace'

type DbClient = ReturnType<typeof useDb>

const { chats, messages, researchJobs } = schema

export interface FinishCustomResearchInput {
  db: DbClient
  row: ResearchJobRow
  outcome: ResearchOutcome
  progress: ResearchProgress
  evidence: ResearchEvidenceStore
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  logger?: LoggerLike
}

/** The search of the model counts for the provider that ran it. */
function toUsageSearchProvider(
  row: Pick<ResearchJobRow, 'provider' | 'searchProvider'>,
): Pick<MessageUsage, 'searchProvider'> {
  if (row.searchProvider !== 'native') {
    return row.searchProvider ? { searchProvider: row.searchProvider } : {}
  }

  return isSearchProvider(row.provider) ? { searchProvider: row.provider } : {}
}

/**
 * The usage of the whole run on its one message, so the statistics and the
 * cost of the chat count a run like any other reply. An unknown cost stays
 * out of it, never 0.
 */
export function buildCustomResearchUsage(
  row: Pick<ResearchJobRow, 'modelId' | 'provider' | 'searchProvider'>,
  progress: ResearchProgress,
): MessageUsage {
  const {
    cachedInputTokens, hasUnknownCost, inputTokens, outputTokens,
    searchCalls, searchCostUsd, tokenCostUsd,
  } = progress
  const isTokenCostKnown = tokenCostUsd > 0 || !hasUnknownCost
  const isSearchCostKnown = searchCostUsd > 0 || !hasUnknownCost

  return {
    model: row.modelId,
    provider: row.provider,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    ...(cachedInputTokens > 0 ? { cachedInputTokens } : {}),
    ...(isTokenCostKnown ? { totalCost: tokenCostUsd } : {}),
    ...(hasUnknownCost ? { costEstimated: true } : {}),
    ...(searchCalls > 0
      ? {
        searchUnits: searchCalls,
        searchBillingUnit: 'search' as const,
        ...toUsageSearchProvider(row),
        ...(isSearchCostKnown ? { searchCost: searchCostUsd } : {}),
      }
      : {}),
  }
}

function buildMetadata(
  row: ResearchJobRow,
  report: ResearchReport,
  progress: ResearchProgress,
): ResearchMetadata {
  const { inputTokens, outputTokens, pageReads, searchCalls } = progress

  return {
    provider: row.provider,
    level: row.level,
    modelId: row.modelId,
    ...(row.startedAt
      ? { durationMs: Date.now() - row.startedAt.getTime() }
      : {}),
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      toolCalls: searchCalls + pageReads,
    },
    custom: {
      gatewayId: row.gatewayId,
      searchProvider: row.searchProvider!,
      searchCalls,
      pageReads,
      sourcesFound: progress.sources,
      costUsd: getKnownResearchCostUsd(progress),
      hasUnknownCost: progress.hasUnknownCost,
      isTruncated: report.isTruncated,
      isNotesOnly: report.isNotesOnly,
      ...(report.stopNotice ? { stopNotice: report.stopNotice } : {}),
    },
  }
}

function collectTrace(steps: readonly ResearchStepRow[]) {
  const segments = steps
    .filter(step => getResearchSegmentIndex(step.name) !== null)
    .sort((left, right) => {
      return getResearchSegmentIndex(left.name)!
        - getResearchSegmentIndex(right.name)!
    })

  return clampResearchTrace(segments.flatMap(step => step.trace ?? []))
}

/**
 * Gives the job the id of its message before the message exists. A second
 * call finds the same id, so a repeated `advance` cannot post two reports.
 */
async function reserveMessageId(
  db: DbClient,
  jobId: string,
): Promise<string | null> {
  await db
    .update(researchJobs)
    .set({ resultMessageId: ulid() })
    .where(and(
      eq(researchJobs.id, jobId),
      isNull(researchJobs.resultMessageId),
      inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))

  const job = await db.query.researchJobs.findFirst({
    where: { id: jobId, status: { in: ACTIVE_RESEARCH_JOB_STATUSES } },
    columns: { resultMessageId: true },
  })

  return job?.resultMessageId ?? null
}

async function endJob(
  db: DbClient,
  jobId: string,
  values: Partial<typeof researchJobs.$inferInsert>,
): Promise<boolean> {
  const ended = await db
    .update(researchJobs)
    .set({ ...values, completedAt: new Date() })
    .where(and(
      eq(researchJobs.id, jobId),
      inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))
    .returning({ id: researchJobs.id })

  return ended.length > 0
}

/**
 * Deletes the page extracts of a run. A failure is only logged: the sweep
 * deletes whatever is left.
 */
export async function clearResearchEvidence(
  evidence: ResearchEvidenceStore,
  jobId: string,
  logger?: LoggerLike,
): Promise<void> {
  try {
    await evidence.clear()
  } catch (exception) {
    logger?.set({
      research: { phase: 'evidence-clear', jobId },
      attributes: { research: { error: exceptionMessage(exception) } },
    })
  }
}

/** A cancel can arrive between the reservation and the end of the job. */
async function deleteCanceledReport(
  db: DbClient,
  row: ResearchJobRow,
  publicId: string,
): Promise<void> {
  const canceled = await db
    .update(researchJobs)
    .set({ resultMessageId: null })
    .where(and(
      eq(researchJobs.id, row.id),
      eq(researchJobs.status, 'cancelled'),
    ))
    .returning({ id: researchJobs.id })

  if (canceled.length === 0) {
    return
  }

  await db
    .delete(messages)
    .where(and(
      eq(messages.chatId, row.chatId),
      eq(messages.publicId, publicId),
    ))
}

async function postReport(
  input: FinishCustomResearchInput,
  report: ResearchReport,
): Promise<boolean> {
  const { db, progress, row } = input
  const publicId = await reserveMessageId(db, row.id)

  if (!publicId) {
    return false
  }

  const usage = buildCustomResearchUsage(row, progress)

  await insertMessageWithPublicId({
    db,
    values: {
      chatId: row.chatId,
      role: 'assistant',
      parts: buildResearchAssistantParts({
        text: report.text,
        sources: report.sources,
        trace: collectTrace(await readResearchSteps(db, row.id)),
        metadata: buildMetadata(row, report, progress),
      }),
      tools: [],
      reasoning: 'off',
      usage,
    },
    publicId,
    ignoreConflict: true,
  })

  const isEnded = await endJob(db, row.id, {
    status: 'completed',
    progress,
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      toolCalls: progress.searchCalls + progress.pageReads,
    },
  })

  if (!isEnded) {
    await deleteCanceledReport(db, row, publicId)

    return false
  }

  await logResearchRun(row, {
    outcome: 'completed',
    progress,
    sourcesCited: report.sources.length,
  }, input.waitUntil)

  await db.update(chats)
    .set({ activityAt: new Date() })
    .where(eq(chats.id, row.chatId))

  return true
}

/**
 * Ends a run: the report goes to the chat, or the error to the job. Safe to
 * call again after any failure in the middle.
 */
export async function finishCustomResearch(
  input: FinishCustomResearchInput,
): Promise<void> {
  const { db, evidence, logger, outcome, progress, row } = input
  const isEnded = outcome.kind === 'completed'
    ? await postReport(input, outcome.report)
    : await endJob(db, row.id, {
      status: 'failed',
      error: outcome.error,
      progress,
    })

  logger?.set({
    research: { phase: 'finish', jobId: row.id, status: outcome.kind },
    attributes: {
      research: {
        ended: isEnded,
        sources: progress.sources,
        segmentsDone: progress.segmentsDone,
        searchCalls: progress.searchCalls,
        pageReads: progress.pageReads,
        ...(outcome.kind === 'failed'
          ? { errorCode: outcome.error.code }
          : {}),
      },
    },
  })

  if (isEnded && outcome.kind === 'failed') {
    await logResearchRun(row, {
      outcome: 'failed',
      progress,
      errorCode: outcome.error.code,
    }, input.waitUntil)
  }

  if (isEnded && outcome.kind === 'completed') {
    await notifyResearchReady({
      db,
      job: row,
      vapid: input.vapid,
      waitUntil: input.waitUntil,
    })
  }

  await clearResearchEvidence(evidence, row.id, logger)
}
