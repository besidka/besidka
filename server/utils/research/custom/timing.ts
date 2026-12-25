import type { CustomResearchJob } from '~~/server/utils/research/custom/types.d'
import { getResearchTimeFactor } from '#shared/utils/research-custom'
import {
  getResearchSegmentIndex,
  RESEARCH_PLAN_STEP,
} from '~~/server/utils/research/custom/step-names'

const SECOND_MS = 1000
const PLAN_TIMEOUT_MS = 100 * SECOND_MS
const SEGMENT_TIMEOUT_MS = 250 * SECOND_MS
const REPORT_TIMEOUT_MS = 360 * SECOND_MS
const MIN_TIMEOUT_MS = 60 * SECOND_MS

/** A step ends itself this long before the Worker gives up on it. */
const STEP_MARGIN_MS = 10 * SECOND_MS

const SEARCH_MS = 140 * SECOND_MS
const MIN_SEARCH_MS = 45 * SECOND_MS

type ResearchClock = Pick<CustomResearchJob, 'budget' | 'startedAt'>

/** How long the Worker waits for a step. It never outlasts the run by much. */
export function getResearchStepTimeoutMs(
  step: string,
  job: ResearchClock,
  now: number,
): number {
  const wantedMs = step === RESEARCH_PLAN_STEP
    ? PLAN_TIMEOUT_MS
    : getResearchSegmentIndex(step) === null
      ? REPORT_TIMEOUT_MS
      : SEGMENT_TIMEOUT_MS
  const timeFactor = getResearchTimeFactor(job.budget.reasoning)
  const leftMs = job.startedAt + job.budget.caps.hardWallClockMs - now

  return Math.max(Math.min(wantedMs * timeFactor, leftMs), MIN_TIMEOUT_MS)
}

/** How long a step works before it saves what it has and ends. */
export function getResearchStepWorkMs(
  step: string,
  job: ResearchClock,
  now: number,
): number {
  return getResearchStepTimeoutMs(step, job, now) - STEP_MARGIN_MS
}

/** The part of a segment for searching. The rest is for its notes. */
export function getResearchSearchMs(job: ResearchClock, now: number): number {
  const leftMs = job.startedAt + job.budget.caps.wallClockMs - now
  const searchMs = SEARCH_MS * getResearchTimeFactor(job.budget.reasoning)

  return Math.max(Math.min(searchMs, leftMs), MIN_SEARCH_MS)
}
