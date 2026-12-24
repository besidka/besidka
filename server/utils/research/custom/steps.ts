import { and, eq, inArray } from 'drizzle-orm'
import type {
  ResearchRunSignal,
  ResearchStepProgress,
  ResearchStepRow,
} from '~~/server/utils/research/custom/types.d'
import * as schema from '~~/server/db/schema'
import { clampResearchTrace } from '~~/server/utils/research/trace'

type DbClient = ReturnType<typeof useDb>

const { researchJobs, researchSteps } = schema

/** The newest lines matter: the progress view shows what happens now. */
const STEP_TRACE_ENTRIES = 30

function toRowValues(progress: ResearchStepProgress) {
  return {
    usage: progress.usage,
    sources: progress.sources,
    trace: clampResearchTrace(progress.trace.slice(-STEP_TRACE_ENTRIES)),
  }
}

/**
 * The insert is the claim. `false` means that this step already ran, so the
 * caller must not spend anything.
 */
export async function claimResearchStep(
  db: DbClient,
  jobId: string,
  name: string,
): Promise<boolean> {
  const claimed = await db
    .insert(researchSteps)
    .values({ jobId, name, status: 'running' })
    .onConflictDoNothing()
    .returning({ name: researchSteps.name })

  return claimed.length > 0
}

async function readRunSignal(
  db: DbClient,
  jobId: string,
): Promise<ResearchRunSignal> {
  const job = await db.query.researchJobs.findFirst({
    where: { id: jobId },
    columns: { status: true, stopRequestedAt: true },
  })

  return {
    isActive: job?.status === 'pending' || job?.status === 'running',
    stopRequested: Boolean(job?.stopRequestedAt),
  }
}

export async function isResearchJobActive(
  db: DbClient,
  jobId: string,
): Promise<boolean> {
  return (await readRunSignal(db, jobId)).isActive
}

/**
 * Saves what a step used so far and reads whether the run goes on. A step
 * that was given up as lost no longer matches, so it stops too.
 */
export async function saveResearchStep(
  db: DbClient,
  jobId: string,
  name: string,
  progress: ResearchStepProgress,
): Promise<ResearchRunSignal> {
  const saved = await db
    .update(researchSteps)
    .set(toRowValues(progress))
    .where(and(
      eq(researchSteps.jobId, jobId),
      eq(researchSteps.name, name),
      eq(researchSteps.status, 'running'),
    ))
    .returning({ name: researchSteps.name })
  const signal = await readRunSignal(db, jobId)

  return {
    ...signal,
    isActive: signal.isActive && saved.length > 0,
  }
}

/** `false` when the step was given up as lost before it ended. */
export async function finishResearchStep(
  db: DbClient,
  jobId: string,
  name: string,
  status: 'done' | 'failed',
  progress: ResearchStepProgress,
): Promise<boolean> {
  const finished = await db
    .update(researchSteps)
    .set({ ...toRowValues(progress), status, finishedAt: new Date() })
    .where(and(
      eq(researchSteps.jobId, jobId),
      eq(researchSteps.name, name),
      eq(researchSteps.status, 'running'),
    ))
    .returning({ name: researchSteps.name })

  return finished.length > 0
}

export async function readResearchSteps(
  db: DbClient,
  jobId: string,
): Promise<ResearchStepRow[]> {
  return await db.query.researchSteps.findMany({
    where: { jobId },
    columns: {
      name: true,
      status: true,
      usage: true,
      sources: true,
      trace: true,
    },
  })
}

/**
 * The orchestrator asks what comes next only after every step of the round
 * ended, so a step that still runs then has lost its connection.
 */
export async function failLostResearchSteps(
  db: DbClient,
  jobId: string,
): Promise<void> {
  await db
    .update(researchSteps)
    .set({ status: 'failed', finishedAt: new Date() })
    .where(and(
      eq(researchSteps.jobId, jobId),
      eq(researchSteps.status, 'running'),
    ))
}

export async function saveResearchProgress(
  db: DbClient,
  jobId: string,
  progress: typeof researchJobs.$inferSelect['progress'],
): Promise<void> {
  await db
    .update(researchJobs)
    .set({ progress })
    .where(and(
      eq(researchJobs.id, jobId),
      inArray(researchJobs.status, ['pending', 'running']),
    ))
}
