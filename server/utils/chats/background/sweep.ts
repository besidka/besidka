import type { ResearchRuntime } from '~~/server/utils/research/runtime'
import { and, lt, notInArray } from 'drizzle-orm'
import {
  ACTIVE_BACKGROUND_RUN_STATUSES,
} from '#shared/utils/background-tasks'
import * as schema from '~~/server/db/schema'
import {
  decideBackgroundRun,
  finishBackgroundRun,
} from '~~/server/utils/chats/background/advance'
import { terminateResearchWorkflow } from '~~/server/utils/research/custom/workflow'

/** Longer than a round and the retries of the Worker that drives it. */
export const BACKGROUND_RUN_STALE_MS = 20 * 60 * 1000

const RUN_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const SWEEP_BATCH_SIZE = 20

export interface SweepBackgroundRunsResult {
  staleCount: number
  settledCount: number
  deletedCount: number
}

/**
 * Settles runs that nobody drives any more: the Worker ended, ran out of its
 * rounds or was rolled back. The stored reply decides how the run ends, and a
 * run that still had work to do ends as interrupted. The sweep never starts a
 * round itself. It also deletes the rows of runs that ended 30 days ago.
 */
export async function sweepBackgroundRuns(input: {
  db: ReturnType<typeof useDb>
  runtime: ResearchRuntime
  now: number
}): Promise<SweepBackgroundRunsResult> {
  const { db, now, runtime } = input
  const activeStatuses = [...ACTIVE_BACKGROUND_RUN_STATUSES]
  const runs = await db.query.chatBackgroundRuns.findMany({
    where: {
      status: { in: activeStatuses },
      updatedAt: { lt: new Date(now - BACKGROUND_RUN_STALE_MS) },
    },
    orderBy: { updatedAt: 'asc' },
    limit: SWEEP_BATCH_SIZE,
  })
  let settledCount = 0

  for (const run of runs) {
    const decision = await decideBackgroundRun(db, run)

    if (decision.kind === 'wait') {
      continue
    }

    await finishBackgroundRun({
      db,
      run,
      end: decision.kind === 'run'
        ? { status: 'failed', reason: 'interrupted' }
        : { status: decision.status, reason: decision.reason },
      runtime,
    })
    await terminateResearchWorkflow(run.workflowInstanceId)
    settledCount += 1
  }

  const deleted = await db.delete(schema.chatBackgroundRuns)
    .where(and(
      notInArray(schema.chatBackgroundRuns.status, activeStatuses),
      lt(
        schema.chatBackgroundRuns.createdAt,
        new Date(now - RUN_RETENTION_MS),
      ),
    ))
    .returning({ id: schema.chatBackgroundRuns.id })

  return {
    staleCount: runs.length,
    settledCount,
    deletedCount: deleted.length,
  }
}
