import type {
  ResearchProgress,
  ResearchStepUsage,
} from '#shared/types/research-custom.d'
import type {
  ResearchAdvanceResponse,
} from '#shared/utils/research-workflow-protocol'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  CustomResearchJob,
  ResearchNotes,
  ResearchOutcome,
  ResearchPlan,
} from '~~/server/utils/research/custom/types.d'
import type {
  ResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type {
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import { createError } from 'evlog'
import { RESEARCH_ADVANCE_STEP } from '#shared/utils/research-workflow-protocol'
import { resolveKnowledgeTokenFamily } from '#shared/utils/project-knowledge-budget'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import {
  advanceResearch,
  readResearchNotes,
  RESEARCH_PARALLEL_SEGMENTS,
} from '~~/server/utils/research/custom/advance'
import {
  getResearchSegmentAllowance,
  getResearchSegmentCostShareUsd,
  sumResearchUsage,
} from '~~/server/utils/research/custom/budget'
import {
  estimateResearchWritingReserveUsd,
} from '~~/server/utils/research/custom/estimate'
import { planResearch } from '~~/server/utils/research/custom/plan'
import { writeResearchReport } from '~~/server/utils/research/custom/report'
import { researchSegment } from '~~/server/utils/research/custom/segment'
import {
  getResearchSegmentIndex,
  isResearchStepName,
  RESEARCH_PLAN_STEP,
} from '~~/server/utils/research/custom/step-names'
import {
  claimResearchStep,
  finishResearchStep,
  readResearchSteps,
  saveResearchStep,
} from '~~/server/utils/research/custom/steps'
import {
  getResearchSearchMs,
  getResearchStepWorkMs,
} from '~~/server/utils/research/custom/timing'
import {
  createResearchTracker,
  type ResearchTracker,
} from '~~/server/utils/research/custom/tracker'

type DbClient = ReturnType<typeof useDb>

export type ResearchStepResult
  = | ResearchAdvanceResponse
    | { state: 'done' | 'failed' | 'skipped' }

export interface RunResearchStepInput {
  db: DbClient
  job: CustomResearchJob
  step: string
  evidence: ResearchEvidenceStore
  /** Built only after the claim, so a repeated step reads no key. */
  getModel: () => Promise<ResearchModel>
  getSearchClient: () => Promise<ResearchSearchClient>
  finish: (
    outcome: ResearchOutcome,
    progress: ResearchProgress,
  ) => Promise<void>
  /** Aborts when the caller goes away. */
  signal?: AbortSignal
  logger?: LoggerLike
  now?: () => number
}

interface ResearchStepWork {
  input: RunResearchStepInput
  tracker: ResearchTracker
  signal: AbortSignal
  brief: string
  now: number
}

async function readBrief(evidence: ResearchEvidenceStore): Promise<string> {
  const brief = await evidence.readBrief()

  if (!brief) {
    throw createError({
      message: 'The research run has lost its data.',
      status: 500,
      why: 'The brief of the run is missing.',
      fix: 'Start the research again.',
    })
  }

  return brief
}

async function readPlan(
  evidence: ResearchEvidenceStore,
): Promise<ResearchPlan> {
  const plan = await evidence.readPlan()

  if (!plan) {
    throw createError({
      message: 'The research run has lost its data.',
      status: 500,
      why: 'The plan of the run is missing.',
      fix: 'Start the research again.',
    })
  }

  return plan
}

function getWritingReserveUsd(job: CustomResearchJob, brief: string): number {
  const { gatewayId, modelId, providerId } = job.selection

  return estimateResearchWritingReserveUsd({
    caps: job.budget.caps,
    pricePerMillion: job.budget.pricePerMillion,
    brief,
    tokenFamily: resolveKnowledgeTokenFamily({
      providerId: gatewayId ?? providerId ?? '',
      modelId,
      gateway: gatewayId !== null,
    }),
  })
}

async function runPlanStep(work: ResearchStepWork): Promise<void> {
  const { brief, input, now, signal, tracker } = work

  await input.evidence.writePlan(await planResearch({
    model: await input.getModel(),
    tracker,
    signal,
    brief,
    maxParts: input.job.budget.caps.segments,
    now,
  }))
}

async function readFinishedNotes(
  input: RunResearchStepInput,
): Promise<{ notes: ResearchNotes[], usage: ResearchStepUsage }> {
  const steps = await readResearchSteps(input.db, input.job.id)

  return {
    notes: await readResearchNotes(input.evidence, steps),
    usage: sumResearchUsage(steps.map(step => step.usage)),
  }
}

async function runSegmentStep(
  work: ResearchStepWork,
  index: number,
): Promise<void> {
  const { brief, input, now, signal, tracker } = work
  const { evidence, job, step } = input
  const plan = await readPlan(evidence)
  const part = plan.parts[index]

  if (!part) {
    throw createError({
      message: 'This part of the research does not exist.',
      status: 400,
      why: `The plan has ${plan.parts.length} parts.`,
    })
  }

  const { notes, usage } = await readFinishedNotes(input)
  const [model, client] = await Promise.all([
    input.getModel(),
    input.getSearchClient(),
  ])

  await evidence.writeNotes(step, await researchSegment({
    model,
    client,
    tracker,
    signal,
    brief,
    plan,
    part,
    priorNotes: notes,
    allowance: getResearchSegmentAllowance(
      { ...job.budget.caps, segments: plan.parts.length },
      index,
    ),
    costShareUsd: getResearchSegmentCostShareUsd({
      costCapUsd: job.costCapUsd,
      usage,
      writingReserveUsd: getWritingReserveUsd(job, brief),
      parallelSegments: RESEARCH_PARALLEL_SEGMENTS,
    }),
    searchMs: getResearchSearchMs(job, now),
    now,
  }))
}

async function runReportStep(work: ResearchStepWork): Promise<void> {
  const { brief, input, now, signal, tracker } = work
  const { evidence, job } = input
  const [plan, { notes }] = await Promise.all([
    readPlan(evidence),
    readFinishedNotes(input),
  ])

  await evidence.writeReport(await writeResearchReport({
    model: await input.getModel(),
    tracker,
    signal,
    brief,
    plan,
    notes,
    preset: job.budget.preset,
    now,
  }))
}

async function runWork(work: ResearchStepWork): Promise<void> {
  const { step } = work.input
  const segmentIndex = getResearchSegmentIndex(step)

  if (step === RESEARCH_PLAN_STEP) {
    await runPlanStep(work)
  } else if (segmentIndex !== null) {
    await runSegmentStep(work, segmentIndex)
  } else {
    await runReportStep(work)
  }
}

async function runClaimedStep(
  input: RunResearchStepInput,
  now: number,
): Promise<ResearchStepResult> {
  const { db, evidence, job, step } = input
  const abortController = new AbortController()
  const tracker = createResearchTracker({
    job,
    abort: () => abortController.abort(),
    save: progress => saveResearchStep(db, job.id, step, progress),
  })
  const signal = AbortSignal.any([
    abortController.signal,
    AbortSignal.timeout(getResearchStepWorkMs(step, job, now)),
    ...(input.signal ? [input.signal] : []),
  ])
  let status: 'done' | 'failed' = 'done'

  try {
    await runWork({
      input,
      tracker,
      signal,
      brief: await readBrief(evidence),
      now,
    })
  } catch (exception) {
    status = 'failed'

    const { gatewayId, providerId } = job.selection
    const failure = normalizeChatError({
      error: exception,
      providerId: gatewayId ?? providerId ?? undefined,
    })

    input.logger?.set({
      research: { jobId: job.id, phase: step },
      attributes: {
        research: { errorCode: failure.code, errorStatus: failure.status },
      },
    })

    if (!abortController.signal.aborted) {
      await evidence.writeFailure(step, failure)
    }
  }

  const isFinished = await finishResearchStep(
    db,
    job.id,
    step,
    status,
    tracker.getProgress(),
  )

  return { state: isFinished ? status : 'skipped' }
}

/**
 * Runs one step of an active job. The caller has already checked the token
 * and that the job is active. A step whose row exists spends nothing.
 */
export async function runResearchStep(
  input: RunResearchStepInput,
): Promise<ResearchStepResult> {
  const { db, evidence, job, step } = input
  const now = input.now?.() ?? Date.now()

  if (step === RESEARCH_ADVANCE_STEP) {
    return await advanceResearch({
      db,
      job,
      evidence,
      writingReserveUsd: getWritingReserveUsd(job, await readBrief(evidence)),
      now,
      finish: input.finish,
    })
  }

  if (!isResearchStepName(step)) {
    throw createError({
      message: 'Unknown research step.',
      status: 400,
      why: 'The step name is not one of this run.',
    })
  }

  if (!await claimResearchStep(db, job.id, step)) {
    return { state: 'skipped' }
  }

  return await runClaimedStep(input, now)
}
