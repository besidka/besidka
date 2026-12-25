import { and, eq, inArray } from 'drizzle-orm'
import type { ResearchJobStatus } from '#shared/types/research.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VapidKeys } from '~~/server/utils/push'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import * as schema from '~~/server/db/schema'
import { RESEARCH_ADVANCE_STEP } from '#shared/utils/research-workflow-protocol'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { releaseCustomResearch } from '~~/server/utils/research/custom/end'
import {
  RESEARCH_EVIDENCE_PREFIX,
  type ResearchEvidenceBucket,
} from '~~/server/utils/research/custom/evidence'
import {
  executeCustomResearchStep,
} from '~~/server/utils/research/custom/execute'
import { toCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { logResearchRun } from '~~/server/utils/research/run-log'

const MINUTE_MS = 60_000

/** The start takes seconds, so a job without a start time has crashed. */
const START_GRACE_MS = 5 * MINUTE_MS

/** The background Worker ends a run by itself within this time. */
const END_GRACE_MS = 3 * MINUTE_MS

/**
 * An error while a lost run ends is often a short outage, so each sweep tries
 * again until then. Well before the sweep deletes the notes.
 */
const GIVE_UP_MS = 60 * MINUTE_MS

/** Longer than any run, so no active run can lose its data. */
const EVIDENCE_MAX_AGE_MS = 2 * 60 * MINUTE_MS

const EVIDENCE_BATCH = 1000

export type SettleCustomResearchOutcome
  = | 'finalized'
    | 'still-running'
    | 'failed'

export interface SettleCustomResearchInput {
  db: ReturnType<typeof useDb>
  row: ResearchJobRow
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  logger?: LoggerLike
  now?: number
}

function isOverdue(row: ResearchJobRow, now: number): boolean {
  const job = toCustomResearchJob(row)

  if (!job) {
    return now - row.createdAt.getTime() > START_GRACE_MS
  }

  return now - job.startedAt
    > job.budget.caps.hardWallClockMs + END_GRACE_MS
}

function isActiveStatus(status: ResearchJobStatus): boolean {
  return ACTIVE_RESEARCH_JOB_STATUSES.includes(status)
}

async function failJob(input: SettleCustomResearchInput): Promise<void> {
  const { db, logger, row } = input
  const error = normalizeChatError({
    error: new Error('The research run lost its background worker.'),
    code: row.startedAt ? 'research-timeout' : 'research-start-failed',
  })
  const failed = await db
    .update(schema.researchJobs)
    .set({
      status: 'failed',
      completedAt: new Date(),
      error,
    })
    .where(and(
      eq(schema.researchJobs.id, row.id),
      inArray(schema.researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))
    .returning()
    .get()

  if (failed) {
    const { progress } = await readCustomResearchLiveView(db, failed)

    await logResearchRun(failed, {
      outcome: 'failed',
      progress,
      errorCode: error.code,
    }, input.waitUntil)
  }

  await releaseCustomResearch(row, logger)
}

/**
 * Ends a run whose background Worker is gone. Past the hard limit `advance`
 * starts nothing and delivers what exists: the report, the notes or an
 * error. A run that is not overdue is left alone, and one that could not end
 * because of an error keeps its notes for the next try.
 */
export async function settleCustomResearch(
  input: SettleCustomResearchInput,
): Promise<SettleCustomResearchOutcome> {
  const { db, logger, row, vapid, waitUntil } = input

  const now = input.now ?? Date.now()

  if (!isOverdue(row, now)) {
    return 'still-running'
  }

  const canRetry = row.startedAt !== null
    && toCustomResearchJob(row) !== null
    && now - row.startedAt.getTime() <= GIVE_UP_MS

  try {
    if (row.startedAt) {
      await executeCustomResearchStep({
        db,
        row,
        step: RESEARCH_ADVANCE_STEP,
        vapid,
        waitUntil,
        logger,
      })
    }
  } catch (exception) {
    logger?.set({
      research: { phase: 'settle', jobId: row.id },
      attributes: { research: exceptionSummary(exception) },
    })
  }

  const settled = await db.query.researchJobs.findFirst({
    where: { id: row.id },
    columns: { status: true },
  })

  if (settled?.status === 'completed') {
    return 'finalized'
  }

  if (canRetry && settled && isActiveStatus(settled.status)) {
    return 'still-running'
  }

  await failJob(input)

  return 'failed'
}

/**
 * Deletes page extracts that a run left behind, for example when a step
 * wrote its notes just after the run was canceled.
 */
export async function sweepResearchEvidence(
  bucket: ResearchEvidenceBucket,
  now: number = Date.now(),
): Promise<number> {
  const page = await bucket.list({
    prefix: RESEARCH_EVIDENCE_PREFIX,
    limit: EVIDENCE_BATCH,
  })
  const expiredKeys = page.objects
    .filter(object => now - object.uploaded.getTime() > EVIDENCE_MAX_AGE_MS)
    .map(object => object.key)

  if (expiredKeys.length > 0) {
    await bucket.delete(expiredKeys)
  }

  return expiredKeys.length
}
