import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { describeResearchAdapterException } from '~~/server/utils/research/adapter-error'
import { getResearchAdapter } from '~~/server/utils/research/adapters'
import { mockResearchAdapter } from '~~/server/utils/research/adapters/mock'
import { releaseCustomResearch } from '~~/server/utils/research/custom/end'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { getHostedResearchProviderId } from '~~/server/utils/research/hosted-provider'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { readApiKeyToEndWork } from '~~/server/utils/keys/resolver'
import { logResearchRun } from '~~/server/utils/research/run-log'

type DbClient = ReturnType<typeof useDb>

const { researchJobs } = schema

export interface CancelResearchJobResult {
  job: ResearchJobRow
  /** False when the job had already ended. */
  cancelled: boolean
}

/** Tells the provider to stop. A refusal never blocks the cancel here. */
async function cancelHostedResearch(
  job: ResearchJobRow,
  logger: LoggerLike,
): Promise<void> {
  const providerId = getHostedResearchProviderId(job)

  if (!providerId || !job.providerJobId) {
    return
  }

  const apiKey = await readApiKeyToEndWork({
    userId: job.userId,
    organizationId: job.organizationId,
    provider: providerId,
    ownerType: job.keyOwners?.[providerId],
  })

  if (!apiKey) {
    return
  }

  const useMockAdapter = useRuntimeConfig().researchMockEnabled
    && job.providerJobId.startsWith('mock_')
  const adapter = useMockAdapter
    ? mockResearchAdapter
    : getResearchAdapter(providerId)

  try {
    await adapter.cancel(job.providerJobId, apiKey)
  } catch (exception) {
    const exceptionDetails = describeResearchAdapterException(exception)

    // Without the message: a provider can repeat the request in it.
    logger.set({
      research: {
        phase: 'cancel',
        jobId: job.id,
        errorStatus: exceptionDetails.status,
      },
      attributes: { research: exceptionSummary(exception) },
    })
  }
}

/**
 * Cancels a research run, custom or hosted, and keeps what it spent so far.
 * The caller has already checked that the job belongs to the user. A job
 * that ended before, or at the same moment, comes back unchanged.
 */
export async function cancelResearchJob(
  db: DbClient,
  job: ResearchJobRow,
  logger: LoggerLike,
): Promise<CancelResearchJobResult> {
  if (!ACTIVE_RESEARCH_JOB_STATUSES.includes(job.status)) {
    return { job, cancelled: false }
  }

  await cancelHostedResearch(job, logger)

  const spent = isCustomResearchJob(job)
    ? { progress: (await readCustomResearchLiveView(db, job)).progress }
    : {}
  const updated = await db.update(researchJobs)
    .set({ ...spent, status: 'cancelled', completedAt: new Date() })
    .where(and(
      eq(researchJobs.id, job.id),
      inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))
    .returning()
    .get()

  if (!updated) {
    const refetched = await db.query.researchJobs.findFirst({
      where: { id: job.id },
    })

    return { job: refetched ?? job, cancelled: false }
  }

  if (isCustomResearchJob(updated)) {
    await releaseCustomResearch(updated, logger)
  }

  await logResearchRun(updated, {
    outcome: 'canceled',
    progress: updated.progress,
  })

  return { job: updated, cancelled: true }
}
