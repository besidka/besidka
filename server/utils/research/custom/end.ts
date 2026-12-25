import { and, eq, inArray } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import * as schema from '~~/server/db/schema'
import { openResearchEvidence } from '~~/server/utils/research/custom/execute'
import { clearResearchEvidence } from '~~/server/utils/research/custom/finish'
import {
  terminateResearchWorkflow,
} from '~~/server/utils/research/custom/workflow'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { logResearchRun } from '~~/server/utils/research/run-log'

type DbClient = ReturnType<typeof useDb>

const { researchJobs } = schema

/** Frees what a canceled run holds outside of the database. */
export async function releaseCustomResearch(
  job: Pick<ResearchJobRow, 'id' | 'workflowInstanceId'>,
  logger?: LoggerLike,
): Promise<void> {
  await terminateResearchWorkflow(job.workflowInstanceId, logger)
  await clearResearchEvidence(openResearchEvidence(job.id), job.id, logger)
}

/**
 * Cancels the custom runs of an account, or of some of its chats, before
 * their rows go. A step that works right now sees it when it saves next.
 */
export async function cancelCustomResearchRuns(
  db: DbClient,
  input: { userId: number, chatIds?: string[] },
  logger?: LoggerLike,
): Promise<number> {
  const { chatIds, userId } = input
  const canceled = await db
    .update(researchJobs)
    .set({ status: 'cancelled', completedAt: new Date() })
    .where(and(
      eq(researchJobs.userId, userId),
      eq(researchJobs.engine, 'custom'),
      inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
      ...(chatIds ? [inArray(researchJobs.chatId, chatIds)] : []),
    ))
    .returning()

  for (const job of canceled) {
    const { progress } = await readCustomResearchLiveView(db, job)

    await logResearchRun(job, { outcome: 'canceled', progress })
    await releaseCustomResearch(job, logger)
  }

  return canceled.length
}
