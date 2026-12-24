export const RESEARCH_PLAN_STEP = 'plan'

export const RESEARCH_REPORT_STEP = 'report'

/** The one more try after a failed report. */
export const RESEARCH_REPORT_RETRY_STEP = 'report-2'

const SEGMENT_STEP = /^segment-(\d{1,2})$/

export function getResearchSegmentStep(index: number): string {
  return `segment-${index + 1}`
}

/** The index of a segment step from 0, or `null` for any other name. */
export function getResearchSegmentIndex(step: string): number | null {
  const number = Number(SEGMENT_STEP.exec(step)?.[1])

  return Number.isInteger(number) && number > 0 ? number - 1 : null
}

export function isResearchStepName(step: string): boolean {
  return step === RESEARCH_PLAN_STEP
    || step === RESEARCH_REPORT_STEP
    || step === RESEARCH_REPORT_RETRY_STEP
    || getResearchSegmentIndex(step) !== null
}
