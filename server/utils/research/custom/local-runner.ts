import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VapidKeys } from '~~/server/utils/push'
import {
  RESEARCH_ADVANCE_STEP,
  RESEARCH_MAX_ROUNDS,
} from '#shared/utils/research-workflow-protocol'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  executeCustomResearchStep,
} from '~~/server/utils/research/custom/execute'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'

export interface RunResearchLocallyInput {
  db: ReturnType<typeof useDb>
  jobId: string
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  logger?: LoggerLike
}

/**
 * Takes the place of the `besidka-research` Workflow where it does not
 * exist: in `nuxt dev`, and for the research mock in the local Workers
 * runtime. A deployed app never uses it for a real run, because nothing
 * keeps a request alive for that long.
 */
export async function runResearchLocally(
  input: RunResearchLocallyInput,
): Promise<void> {
  const { db, jobId, logger, vapid, waitUntil } = input

  async function runStep(step: string) {
    const row = await db.query.researchJobs.findFirst({
      where: { id: jobId, status: { in: ACTIVE_RESEARCH_JOB_STATUSES } },
    })

    return row
      ? await executeCustomResearchStep({
        db,
        row,
        step,
        vapid,
        waitUntil,
        logger,
      })
      : { state: 'finished' as const }
  }

  try {
    for (let round = 1; round <= RESEARCH_MAX_ROUNDS; round += 1) {
      const plan = await runStep(RESEARCH_ADVANCE_STEP)

      if (plan.state !== 'run') {
        return
      }

      await Promise.all(plan.steps.map(step => runStep(step.name)))
    }
  } catch (exception) {
    logger?.set({
      research: { phase: 'local-run', jobId },
      attributes: { research: { error: exceptionMessage(exception) } },
    })
  }
}
