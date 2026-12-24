import { describe, expect, it } from 'vitest'
import {
  RESEARCH_PRESETS,
  getResearchCaps,
} from '#shared/utils/research-custom'
import {
  createEmptyResearchUsage,
  getResearchSegmentAllowance,
  getResearchWritingReason,
  isResearchPastHardLimit,
  sumResearchUsage,
  type ResearchBudgetState,
} from '~~/server/utils/research/custom/budget'

const caps = getResearchCaps('standard', 'exa')

function createState(
  changes: Partial<ResearchBudgetState> = {},
): ResearchBudgetState {
  return {
    caps,
    costCapUsd: 1,
    usage: createEmptyResearchUsage(),
    segmentsDone: 0,
    segmentsPlanned: 8,
    writingReserveUsd: 0.1,
    startedAt: 0,
    now: 0,
    stopRequested: false,
    ...changes,
  }
}

describe('getResearchSegmentAllowance', () => {
  it.each(RESEARCH_PRESETS)('splits every cap of %s in full', (preset) => {
    const presetCaps = getResearchCaps(preset, 'exa')
    const allowances = Array.from(
      { length: presetCaps.segments },
      (_value, index) => getResearchSegmentAllowance(presetCaps, index),
    )
    const total = allowances.reduce((sum, allowance) => {
      return {
        searchCalls: sum.searchCalls + allowance.searchCalls,
        pageReads: sum.pageReads + allowance.pageReads,
        sources: sum.sources + allowance.sources,
      }
    })

    expect(total).toEqual({
      searchCalls: presetCaps.searchCalls,
      pageReads: presetCaps.pageReads,
      sources: presetCaps.sources,
    })
  })

  it('gives nothing to a segment outside the run', () => {
    const empty = { searchCalls: 0, pageReads: 0, sources: 0 }

    expect(getResearchSegmentAllowance(caps, caps.segments)).toEqual(empty)
    expect(getResearchSegmentAllowance(caps, -1)).toEqual(empty)
  })
})

describe('sumResearchUsage', () => {
  it('adds the rows and skips steps that were lost', () => {
    const usage = {
      searchCalls: 2,
      pageReads: 3,
      inputTokens: 100,
      outputTokens: 10,
      cachedInputTokens: 40,
      tokenCostUsd: 0.25,
      searchCostUsd: 0.5,
      hasUnknownCost: false,
    }

    expect(sumResearchUsage([usage, null, usage])).toEqual({
      searchCalls: 4,
      pageReads: 6,
      inputTokens: 200,
      outputTokens: 20,
      cachedInputTokens: 80,
      tokenCostUsd: 0.5,
      searchCostUsd: 1,
      hasUnknownCost: false,
    })
  })

  it('keeps the known cost next to an unknown one', () => {
    const known = { ...createEmptyResearchUsage(), tokenCostUsd: 0.5 }
    const unknown = { ...createEmptyResearchUsage(), hasUnknownCost: true }

    expect(sumResearchUsage([known, unknown, known])).toMatchObject({
      tokenCostUsd: 1,
      hasUnknownCost: true,
    })
  })
})

describe('getResearchWritingReason', () => {
  it('lets a fresh run go on', () => {
    expect(getResearchWritingReason(createState())).toBeNull()
  })

  it('stops when the user asks for the report', () => {
    expect(getResearchWritingReason(createState({ stopRequested: true })))
      .toBe('stop-requested')
  })

  it('stops after the last planned segment', () => {
    expect(getResearchWritingReason(createState({
      segmentsDone: 3,
      segmentsPlanned: 3,
    }))).toBe('segments')
    expect(getResearchWritingReason(createState({
      segmentsDone: caps.segments,
      segmentsPlanned: caps.segments + 5,
    }))).toBe('segments')
  })

  it('stops at 90% of the time', () => {
    const limitMs = caps.wallClockMs * 0.9

    expect(getResearchWritingReason(createState({ now: limitMs - 1 })))
      .toBeNull()
    expect(getResearchWritingReason(createState({ now: limitMs })))
      .toBe('wall-clock')
  })

  it('keeps the price of the report free inside the cost cap', () => {
    const usage = { ...createEmptyResearchUsage(), searchCostUsd: 0.5 }

    expect(getResearchWritingReason(createState({
      usage: { ...usage, tokenCostUsd: 0.25 },
    }))).toBeNull()
    expect(getResearchWritingReason(createState({
      usage: { ...usage, tokenCostUsd: 0.35 },
    }))).toBe('cost-cap')
  })

  it('keeps the cost cap when a part of the cost is unknown', () => {
    expect(getResearchWritingReason(createState({
      usage: {
        ...createEmptyResearchUsage(),
        hasUnknownCost: true,
        searchCostUsd: 0.85,
      },
    }))).toBe('cost-cap')
  })
})

describe('isResearchPastHardLimit', () => {
  it('ends a run at the hard limit', () => {
    const state = { caps, startedAt: 0 }

    expect(isResearchPastHardLimit({
      ...state,
      now: caps.hardWallClockMs - 1,
    })).toBe(false)
    expect(isResearchPastHardLimit({
      ...state,
      now: caps.hardWallClockMs,
    })).toBe(true)
  })
})
