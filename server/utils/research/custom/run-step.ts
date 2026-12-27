import type {
  ResearchPhase,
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
  ResearchNativeSearch,
} from '~~/server/utils/research/custom/native-search'
import type {
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import { createError } from 'evlog'
import { RESEARCH_ADVANCE_STEP } from '#shared/utils/research-workflow-protocol'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { addResearchSubject } from '~~/server/utils/research/custom/brief'
import {
  advanceResearch,
  readResearchNotes,
  RESEARCH_PARALLEL_SEGMENTS,
} from '~~/server/utils/research/custom/advance'
import {
  getAffordableOutputTokens,
  getResearchSegmentAllowance,
  getResearchSegmentCostShareUsd,
  sumResearchUsage,
} from '~~/server/utils/research/custom/budget'
import {
  estimateResearchWritingReserveUsd,
  getResearchTokenFamily,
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
  isResearchJobActive,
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
import { readModelKeyOwnerType } from '~~/server/utils/gateways/key-owner'
import {
  readGoneKeyOwner,
  researchKeyScope,
} from '~~/server/utils/research/key-owners'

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
  getSearchClient: () => Promise<ResearchSearchClient | ResearchNativeSearch>
  /** Whether the run may start one more round. */
  isAllowed?: () => Promise<boolean>
  /** The error of a key that the phase needs and that is gone. */
  findKeyError?: (phase: ResearchPhase) => Promise<ChatErrorPayload | null>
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
  /**
   * Keeps the result of the step, but only while the run is active: what is
   * written after a run was canceled would stay after its data was deleted.
   */
  keep: (write: () => Promise<void>) => Promise<void>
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
  return estimateResearchWritingReserveUsd({
    caps: job.budget.caps,
    pricePerMillion: job.budget.pricePerMillion,
    brief,
    tokenFamily: getResearchTokenFamily(job.selection),
    reasoning: job.budget.reasoning,
  })
}

async function runPlanStep(work: ResearchStepWork): Promise<void> {
  const { brief, input, keep, now, signal, tracker } = work
  const chatContext = await input.evidence.readChatContext() ?? ''
  const plan = await planResearch({
    model: await input.getModel(),
    tracker,
    signal,
    brief,
    chatContext,
    maxParts: input.job.budget.caps.segments,
    now,
  })

  if (chatContext && !plan.subject) {
    input.logger?.set({
      research: { jobId: input.job.id, phase: RESEARCH_PLAN_STEP },
      attributes: { research: { isSubjectMissing: true } },
    })
  }

  await keep(() => input.evidence.writePlan(plan))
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
  const { input, keep, now, signal, tracker } = work
  const { evidence, job, step } = input
  const plan = await readPlan(evidence)
  const brief = addResearchSubject(work.brief, plan.subject)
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

  const segmentNotes = await researchSegment({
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
    pricePerMillion: job.budget.pricePerMillion,
    tokenFamily: getResearchTokenFamily(job.selection),
    searchMs: getResearchSearchMs(job, now),
    now,
  })

  await keep(() => evidence.writeNotes(step, segmentNotes))
}

async function runReportStep(work: ResearchStepWork): Promise<void> {
  const { input, keep, now, signal, tracker } = work
  const { evidence, job, step } = input
  const [plan, { notes, usage }] = await Promise.all([
    readPlan(evidence),
    readFinishedNotes(input),
  ])

  const report = await writeResearchReport({
    model: await input.getModel(),
    tracker,
    signal,
    brief: addResearchSubject(work.brief, plan.subject),
    plan,
    notes,
    preset: job.budget.preset,
    getAffordableTokens: (prompt) => {
      return getAffordableOutputTokens({
        costCapUsd: job.costCapUsd,
        usage,
        pricePerMillion: job.budget.pricePerMillion,
        inputTokens: estimateMemoryTokens(
          prompt,
          getResearchTokenFamily(job.selection),
        ),
      })
    },
    now,
  })

  await keep(() => evidence.writeReport(step, report))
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

  async function keep(write: () => Promise<void>): Promise<void> {
    const { isActive } = await tracker.save()

    if (isActive) {
      await write()
    }
  }

  try {
    await runWork({
      input,
      tracker,
      signal,
      brief: await readBrief(evidence),
      now,
      keep,
    })
  } catch (exception) {
    status = 'failed'

    const { gatewayId, providerId } = job.selection
    const failure = normalizeChatError({
      error: exception,
      providerId: gatewayId ?? providerId ?? undefined,
      keyOwner: readGoneKeyOwner(exception) ?? await readModelKeyOwnerType(
        researchKeyScope(job),
        job.selection,
      ),
    })

    input.logger?.set({
      research: { jobId: job.id, phase: step },
      attributes: {
        research: { errorCode: failure.code, errorStatus: failure.status },
      },
    })

    await keep(() => evidence.writeFailure(step, failure))
  }

  const isFinished = await finishResearchStep(
    db,
    job.id,
    step,
    status,
    tracker.getProgress(),
  )

  if (!isFinished || !await isResearchJobActive(db, job.id)) {
    await evidence.removeStep(step)

    return { state: 'skipped' }
  }

  return { state: status }
}

/**
 * Runs one step of an active job. The caller has already checked the token
 * and that the job is active. A step whose row exists spends nothing.
 * `advance` works without a brief: the notes must reach the user even then.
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
      writingReserveUsd: getWritingReserveUsd(
        job,
        await evidence.readBrief() ?? '',
      ),
      now,
      isAllowed: input.isAllowed,
      findKeyError: input.findKeyError,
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
