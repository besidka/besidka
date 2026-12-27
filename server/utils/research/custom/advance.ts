import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type {
  ResearchPhase,
  ResearchProgress,
} from '#shared/types/research-custom.d'
import type {
  ResearchAdvanceResponse,
  ResearchStepPlan,
} from '#shared/utils/research-workflow-protocol'
import type {
  CustomResearchJob,
  ResearchNotes,
  ResearchOutcome,
  ResearchPlan,
  ResearchStepRow,
} from '~~/server/utils/research/custom/types.d'
import type {
  ResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import {
  canRepeatResearchReport,
  getResearchWritingReason,
  isResearchPastHardLimit,
  sumResearchUsage,
} from '~~/server/utils/research/custom/budget'
import {
  createNotesOnlyReport,
} from '~~/server/utils/research/custom/report'
import {
  getResearchSegmentIndex,
  getResearchSegmentStep,
  RESEARCH_PLAN_STEP,
  RESEARCH_REPORT_RETRY_STEP,
  RESEARCH_REPORT_STEP,
} from '~~/server/utils/research/custom/step-names'
import {
  failLostResearchSteps,
  readResearchSteps,
  saveResearchProgress,
} from '~~/server/utils/research/custom/steps'
import {
  getResearchStepTimeoutMs,
} from '~~/server/utils/research/custom/timing'

type DbClient = ReturnType<typeof useDb>

/** Two segments at a time keep a new provider account under its limits. */
export const RESEARCH_PARALLEL_SEGMENTS = 2

/** So many failed segments without a single success end the run. */
const MAX_FAILED_SEGMENTS_AT_START = 2

export type ResearchDecision
  = | { kind: 'run', phase: ResearchPhase, steps: string[] }
    | { kind: 'deliver-report' }
    | { kind: 'deliver-notes' }
    | { kind: 'fail', failedStep: string | null, reason: ResearchFailure }

export type ResearchFailure = 'step' | 'timeout' | 'stopped'

export interface ResearchDecisionInput {
  job: Pick<
    CustomResearchJob,
    'budget' | 'costCapUsd' | 'startedAt' | 'stopRequested'
  >
  steps: readonly ResearchStepRow[]
  segmentsPlanned: number
  writingReserveUsd: number
  now: number
}

/**
 * What a run does next, from nothing but its rows, so a repeated question
 * gets the same answer.
 */
export function decideNextResearchRound(
  input: ResearchDecisionInput,
): ResearchDecision {
  const { job, now, segmentsPlanned, steps } = input
  const { caps } = job.budget
  const byName = new Map(steps.map(step => [step.name, step]))
  const segments = steps.filter((step) => {
    return getResearchSegmentIndex(step.name) !== null
  })
  const segmentsDone = segments.filter(step => step.status === 'done')
  const plan = byName.get(RESEARCH_PLAN_STEP)
  const report = byName.get(RESEARCH_REPORT_STEP)
  const retry = byName.get(RESEARCH_REPORT_RETRY_STEP)

  if (report?.status === 'done' || retry?.status === 'done') {
    return { kind: 'deliver-report' }
  }

  if (isResearchPastHardLimit({ caps, startedAt: job.startedAt, now })) {
    return segmentsDone.length > 0
      ? { kind: 'deliver-notes' }
      : { kind: 'fail', failedStep: null, reason: 'timeout' }
  }

  if (retry) {
    return { kind: 'deliver-notes' }
  }

  if (report) {
    const canRepeat = canRepeatResearchReport({
      costCapUsd: job.costCapUsd,
      usage: sumResearchUsage(steps.map(step => step.usage)),
      firstReport: report.usage,
      writingReserveUsd: input.writingReserveUsd,
    })

    return canRepeat
      ? {
        kind: 'run',
        phase: 'writing',
        steps: [RESEARCH_REPORT_RETRY_STEP],
      }
      : { kind: 'deliver-notes' }
  }

  if (plan?.status === 'failed') {
    return {
      kind: 'fail',
      failedStep: RESEARCH_PLAN_STEP,
      reason: 'step',
    }
  }

  if (!plan) {
    return job.stopRequested
      ? { kind: 'fail', failedStep: null, reason: 'stopped' }
      : { kind: 'run', phase: 'planning', steps: [RESEARCH_PLAN_STEP] }
  }

  const isHopeless = segmentsDone.length === 0
    && segments.length >= MAX_FAILED_SEGMENTS_AT_START
  const writingReason = getResearchWritingReason({
    caps,
    costCapUsd: job.costCapUsd,
    usage: sumResearchUsage(steps.map(step => step.usage)),
    segmentsDone: segments.length,
    segmentsPlanned,
    writingReserveUsd: input.writingReserveUsd,
    startedAt: job.startedAt,
    now,
    stopRequested: job.stopRequested,
  })

  if (!writingReason && !isHopeless) {
    const started = new Set(segments.map(step => step.name))
    const next = Array.from({ length: segmentsPlanned }, (_value, index) => {
      return getResearchSegmentStep(index)
    }).filter(name => !started.has(name))

    return {
      kind: 'run',
      phase: 'researching',
      steps: next.slice(0, RESEARCH_PARALLEL_SEGMENTS),
    }
  }

  if (segmentsDone.length > 0) {
    return { kind: 'run', phase: 'writing', steps: [RESEARCH_REPORT_STEP] }
  }

  return segments.length > 0
    ? { kind: 'fail', failedStep: segments[0]!.name, reason: 'step' }
    : { kind: 'fail', failedStep: null, reason: 'stopped' }
}

/** The user keeps what the finished segments found. */
function decideWithoutSpending(
  steps: readonly ResearchStepRow[],
): ResearchDecision {
  const hasNotes = steps.some((step) => {
    return step.status === 'done'
      && getResearchSegmentIndex(step.name) !== null
  })

  return hasNotes
    ? { kind: 'deliver-notes' }
    : { kind: 'fail', failedStep: null, reason: 'stopped' }
}

export function getResearchProgress(
  steps: readonly ResearchStepRow[],
  phase: ResearchPhase,
  segmentsPlanned: number,
): ResearchProgress {
  const segments = steps.filter((step) => {
    return getResearchSegmentIndex(step.name) !== null
  })

  return {
    ...sumResearchUsage(steps.map(step => step.usage)),
    phase,
    sources: segments.reduce((total, step) => {
      return total + (step.sources ?? 0)
    }, 0),
    segmentsDone: segments.filter(step => step.status === 'done').length,
    segmentsPlanned,
  }
}

export async function readResearchNotes(
  evidence: ResearchEvidenceStore,
  steps: readonly ResearchStepRow[],
): Promise<ResearchNotes[]> {
  const notes: ResearchNotes[] = []
  const names = steps
    .filter((step) => {
      return step.status === 'done'
        && getResearchSegmentIndex(step.name) !== null
    })
    .map(step => step.name)
    .sort((left, right) => {
      return getResearchSegmentIndex(left)! - getResearchSegmentIndex(right)!
    })

  for (const name of names) {
    const note = await evidence.readNotes(name)

    if (note) {
      notes.push(note)
    }
  }

  return notes
}

function buildFailure(
  reason: ResearchFailure,
  stepError: ChatErrorPayload | null,
): ChatErrorPayload {
  if (reason === 'timeout') {
    return normalizeChatError({
      error: new Error('The research run timed out.'),
      code: 'research-timeout',
      status: 504,
    })
  }

  if (reason === 'stopped') {
    return normalizeChatError({
      error: new Error('The research run stopped before it found anything.'),
      code: 'research-cancelled',
      status: 409,
    })
  }

  return stepError ?? normalizeChatError({
    error: new Error('A research step lost its connection.'),
    status: 502,
  })
}

async function resolveOutcome(
  decision: Exclude<ResearchDecision, { kind: 'run' }>,
  evidence: ResearchEvidenceStore,
  steps: readonly ResearchStepRow[],
  plan: ResearchPlan | null,
  keyError: ChatErrorPayload | null,
): Promise<ResearchOutcome> {
  if (decision.kind === 'fail' && keyError) {
    return { kind: 'failed', error: keyError }
  }

  if (decision.kind === 'fail') {
    const stepError = decision.failedStep
      ? await evidence.readFailure(decision.failedStep)
      : null

    return { kind: 'failed', error: buildFailure(decision.reason, stepError) }
  }

  const reportStep = steps.find((step) => {
    return step.status === 'done'
      && [RESEARCH_REPORT_STEP, RESEARCH_REPORT_RETRY_STEP].includes(step.name)
  })
  const report = decision.kind === 'deliver-report' && reportStep
    ? await evidence.readReport(reportStep.name)
    : null

  if (report) {
    return { kind: 'completed', report }
  }

  const notes = await readResearchNotes(evidence, steps)
  const stopNotice = keyError
    ? `${keyError.message} These are the notes that the research had so far.`
    : undefined

  return notes.length > 0
    ? { kind: 'completed', report: createNotesOnlyReport(plan, notes, stopNotice) }
    : { kind: 'failed', error: buildFailure('step', null) }
}

/**
 * Runs between two rounds, when no step works. It is the only writer of the
 * progress on the job, and the only place that ends a run. `finish` must be
 * safe to call twice, because a lost answer makes the Worker ask again.
 */
export async function advanceResearch(input: {
  db: DbClient
  job: CustomResearchJob
  evidence: ResearchEvidenceStore
  writingReserveUsd: number
  now: number
  isAllowed?: () => Promise<boolean>
  findKeyError?: (phase: ResearchPhase) => Promise<ChatErrorPayload | null>
  finish: (
    outcome: ResearchOutcome,
    progress: ResearchProgress,
  ) => Promise<void>
}): Promise<ResearchAdvanceResponse> {
  const { db, evidence, job, now } = input

  await failLostResearchSteps(db, job.id)

  const [steps, plan] = await Promise.all([
    readResearchSteps(db, job.id),
    evidence.readPlan(),
  ])
  const segmentsPlanned = plan?.parts.length ?? 0
  const nextRound = decideNextResearchRound({
    job,
    steps,
    now,
    segmentsPlanned,
    writingReserveUsd: input.writingReserveUsd,
  })
  const isBlocked = nextRound.kind === 'run'
    && input.isAllowed !== undefined
    && !await input.isAllowed()
  const keyError = nextRound.kind === 'run' && !isBlocked
    ? await input.findKeyError?.(nextRound.phase) ?? null
    : null
  const decision = isBlocked || keyError
    ? decideWithoutSpending(steps)
    : nextRound

  if (decision.kind === 'run') {
    await saveResearchProgress(
      db,
      job.id,
      getResearchProgress(steps, decision.phase, segmentsPlanned),
    )

    return {
      state: 'run',
      steps: decision.steps.map((name): ResearchStepPlan => {
        return {
          name,
          timeoutSeconds: Math.ceil(
            getResearchStepTimeoutMs(name, job, now) / 1000,
          ),
        }
      }),
    }
  }

  await input.finish(
    await resolveOutcome(decision, evidence, steps, plan, keyError),
    getResearchProgress(steps, 'writing', segmentsPlanned),
  )

  return { state: 'finished' }
}
