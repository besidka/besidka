import type {
  ResearchBudgetCaps,
  ResearchPricePerMillion,
  ResearchStepUsage,
} from '#shared/types/research-custom.d'

const TOKENS_PER_MILLION = 1_000_000

/** At this share of a cap, a run stops researching and writes the report. */
export const RESEARCH_WRITING_THRESHOLD = 0.9

export type ResearchWritingReason
  = | 'stop-requested'
    | 'segments'
    | 'wall-clock'
    | 'cost-cap'

export interface ResearchSegmentAllowance {
  searchCalls: number
  pageReads: number
  sources: number
}

export interface ResearchBudgetState {
  caps: ResearchBudgetCaps
  costCapUsd: number | null
  usage: ResearchStepUsage
  /** Segments that ended, also the ones that failed. */
  segmentsDone: number
  segmentsPlanned: number
  /** What the report itself is expected to cost. */
  writingReserveUsd: number
  startedAt: number
  now: number
  stopRequested: boolean
}

export function createEmptyResearchUsage(): ResearchStepUsage {
  return {
    searchCalls: 0,
    pageReads: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    tokenCostUsd: 0,
    searchCostUsd: 0,
    hasUnknownCost: false,
  }
}

/**
 * Adds up the rows of all steps. A step that never wrote its usage was lost
 * and counts as nothing here. A cost without a known price sets
 * `hasUnknownCost` and never removes the known part, which the cost cap needs.
 */
export function sumResearchUsage(
  steps: ReadonlyArray<ResearchStepUsage | null>,
): ResearchStepUsage {
  return steps.reduce<ResearchStepUsage>((total, usage) => {
    if (!usage) {
      return total
    }

    return {
      searchCalls: total.searchCalls + usage.searchCalls,
      pageReads: total.pageReads + usage.pageReads,
      inputTokens: total.inputTokens + usage.inputTokens,
      outputTokens: total.outputTokens + usage.outputTokens,
      cachedInputTokens: total.cachedInputTokens + usage.cachedInputTokens,
      tokenCostUsd: total.tokenCostUsd + usage.tokenCostUsd,
      searchCostUsd: total.searchCostUsd + usage.searchCostUsd,
      hasUnknownCost: total.hasUnknownCost || usage.hasUnknownCost,
    }
  }, createEmptyResearchUsage())
}

/** The known cost of tokens, searches and page reads together. */
export function getKnownResearchCostUsd(
  usage: Pick<ResearchStepUsage, 'tokenCostUsd' | 'searchCostUsd'>,
): number {
  return usage.tokenCostUsd + usage.searchCostUsd
}

function getShare(total: number, segments: number, index: number): number {
  const base = Math.floor(total / segments)

  return index < total % segments ? base + 1 : base
}

/**
 * Splits the caps of the run between its segments. Every segment knows its
 * own limit from the start, so segments that run at the same time cannot
 * spend the same search twice and need no shared counter.
 */
export function getResearchSegmentAllowance(
  caps: ResearchBudgetCaps,
  index: number,
): ResearchSegmentAllowance {
  if (index < 0 || index >= caps.segments) {
    return { searchCalls: 0, pageReads: 0, sources: 0 }
  }

  return {
    searchCalls: getShare(caps.searchCalls, caps.segments, index),
    pageReads: getShare(caps.pageReads, caps.segments, index),
    sources: getShare(caps.sources, caps.segments, index),
  }
}

/**
 * Says why a run must stop researching now, or `null` when it can go on.
 * The cost check keeps the price of the report free. It runs between rounds,
 * so a segment also needs its own share of what is left of the cap.
 */
export function getResearchWritingReason(
  state: ResearchBudgetState,
): ResearchWritingReason | null {
  const { caps, costCapUsd } = state

  if (state.stopRequested) {
    return 'stop-requested'
  }

  if (state.segmentsDone >= Math.min(state.segmentsPlanned, caps.segments)) {
    return 'segments'
  }

  if (
    state.now - state.startedAt
    >= caps.wallClockMs * RESEARCH_WRITING_THRESHOLD
  ) {
    return 'wall-clock'
  }

  if (
    costCapUsd !== null
    && getKnownResearchCostUsd(state.usage) + state.writingReserveUsd
    >= costCapUsd * RESEARCH_WRITING_THRESHOLD
  ) {
    return 'cost-cap'
  }

  return null
}

/**
 * The longest answer that the rest of the cost cap pays for, `Infinity`
 * without a cap or without a known price.
 */
export function getAffordableOutputTokens(input: {
  costCapUsd: number | null
  usage: ResearchStepUsage
  pricePerMillion: ResearchPricePerMillion | null
  inputTokens: number
}): number {
  const { costCapUsd, pricePerMillion } = input

  if (costCapUsd === null || !pricePerMillion || pricePerMillion.output <= 0) {
    return Number.POSITIVE_INFINITY
  }

  const leftUsd = costCapUsd
    - getKnownResearchCostUsd(input.usage)
    - input.inputTokens * pricePerMillion.input / TOKENS_PER_MILLION

  return Math.max(
    Math.floor(leftUsd * TOKENS_PER_MILLION / pricePerMillion.output),
    0,
  )
}

/**
 * Whether the cap pays for a second report. The first one shows its price
 * better than any estimate, unless it broke off before the provider said.
 */
export function canRepeatResearchReport(input: {
  costCapUsd: number | null
  usage: ResearchStepUsage
  firstReport: ResearchStepUsage | null
  writingReserveUsd: number
}): boolean {
  const { costCapUsd, firstReport, writingReserveUsd } = input

  if (costCapUsd === null) {
    return true
  }

  const firstUsd = firstReport ? getKnownResearchCostUsd(firstReport) : 0
  const isFirstUnknown = !firstReport || firstReport.hasUnknownCost
  const hiddenUsd = isFirstUnknown
    ? Math.max(writingReserveUsd - firstUsd, 0)
    : 0

  return getKnownResearchCostUsd(input.usage)
    + hiddenUsd
    + Math.max(writingReserveUsd, firstUsd)
    <= costCapUsd
}

export function isResearchPastHardLimit(
  state: Pick<ResearchBudgetState, 'caps' | 'startedAt' | 'now'>,
): boolean {
  return state.now - state.startedAt >= state.caps.hardWallClockMs
}

/**
 * What one segment may cost: its part of the money that is left after the
 * report. Segments of one round start at the same time, so they share it.
 * `null` when the run has no cost cap.
 */
export function getResearchSegmentCostShareUsd(input: {
  costCapUsd: number | null
  usage: ResearchStepUsage
  writingReserveUsd: number
  parallelSegments: number
}): number | null {
  if (input.costCapUsd === null) {
    return null
  }

  const leftUsd = input.costCapUsd * RESEARCH_WRITING_THRESHOLD
    - getKnownResearchCostUsd(input.usage)
    - input.writingReserveUsd

  return Math.max(leftUsd, 0) / Math.max(input.parallelSegments, 1)
}
