import type {
  ResearchBudgetCaps,
  ResearchStepUsage,
} from '#shared/types/research-custom.d'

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
  }
}

function addCosts(left: number | null, right: number | null): number | null {
  return left === null || right === null ? null : left + right
}

/**
 * Adds up the rows of all steps. A step that never wrote its usage was lost
 * and counts as nothing here. One unknown cost makes the sum unknown, so a
 * total is never shown lower than it is.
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
      tokenCostUsd: addCosts(total.tokenCostUsd, usage.tokenCostUsd),
      searchCostUsd: addCosts(total.searchCostUsd, usage.searchCostUsd),
    }
  }, createEmptyResearchUsage())
}

/** The part of the cost that is known. An unknown part counts as nothing. */
export function getKnownResearchCostUsd(
  usage: Pick<ResearchStepUsage, 'tokenCostUsd' | 'searchCostUsd'>,
): number {
  return (usage.tokenCostUsd ?? 0) + (usage.searchCostUsd ?? 0)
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
 * The cost check keeps the price of the report free, so a run that reaches
 * its cap still ends with a report inside the cap.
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

export function isResearchPastHardLimit(
  state: Pick<ResearchBudgetState, 'caps' | 'startedAt' | 'now'>,
): boolean {
  return state.now - state.startedAt >= state.caps.hardWallClockMs
}
