import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import type { CustomResearchJobView } from '#shared/types/research-custom.d'
import {
  RESEARCH_PRESET_CAPS,
} from '#shared/utils/research-custom'
import {
  formatResearchEstimate,
  formatResearchProgress,
  formatResearchSummary,
  formatResearchUsd,
  getResearchCostCapProblem,
  getResearchLevelLabel,
  getResearchModelName,
  getResearchPresetSegments,
  getResearchReportNotice,
  getResearchQuestion,
  parseResearchCostCap,
  resolveAvailableResearchPreset,
} from '../../../app/utils/deep-research'

const progress = {
  phase: 'researching' as const,
  sources: 42,
  segmentsDone: 2,
  segmentsPlanned: 6,
  searchCalls: 18,
  pageReads: 5,
  inputTokens: 1,
  outputTokens: 1,
  cachedInputTokens: 0,
  tokenCostUsd: 0.05,
  searchCostUsd: 0.07,
  hasUnknownCost: false,
}

const view: CustomResearchJobView = {
  gatewayId: null,
  searchProvider: 'exa',
  preset: 'standard',
  caps: RESEARCH_PRESET_CAPS.standard,
  costCapUsd: 0.5,
  progress,
  isStopping: false,
}

const report = {
  gatewayId: null,
  searchProvider: 'exa' as const,
  searchCalls: 1,
  pageReads: 0,
  sourcesFound: 12,
  costUsd: 0.12,
  hasUnknownCost: false,
  isTruncated: false,
  isNotesOnly: false,
}

describe('deep research labels', () => {
  it('offers the largest preset only to accounts that have it', () => {
    expect(getResearchPresetSegments(false).map(segment => segment.value))
      .toEqual(['quick', 'standard'])
    expect(getResearchPresetSegments(true).map(segment => segment.sub))
      .toEqual(['60 sources', '120 sources', '200 sources'])
    expect(resolveAvailableResearchPreset('max', false)).toBe('standard')
    expect(resolveAvailableResearchPreset('max', true)).toBe('max')
  })

  it('names the level of a hosted agent and of a custom run', () => {
    expect(getResearchLevelLabel('thorough')).toBe('Thorough')
    expect(getResearchLevelLabel('quick')).toBe('Quick')
    expect(getResearchLevelLabel('max')).toBe('Maximum')
  })

  it('names a gateway model from its catalog, else by its id', () => {
    const model = { id: 'x/y', name: 'Y model', toolCall: true }

    expect(getResearchModelName('x/y', 'openrouter', { openrouter: [model] }))
      .toBe('Y model')
    expect(getResearchModelName('x/y', 'openrouter', {})).toBe('x/y')
    expect(getResearchModelName('deepseek-flash', null, {}))
      .toContain('DeepSeek')
  })
})

describe('deep research costs', () => {
  it('writes an estimate as a range', () => {
    expect(formatResearchUsd(0.004)).toBe('less than $0.01')
    expect(formatResearchEstimate({ lowUsd: 0.1, highUsd: 0.4 }))
      .toBe('$0.10 to $0.40')
    expect(formatResearchEstimate({ lowUsd: null, highUsd: null }))
      .toBe('Unknown price')
  })

  it('reads a typed limit with a point or a comma', () => {
    expect(parseResearchCostCap(' 0,75 ')).toBe(0.75)
    expect(parseResearchCostCap('')).toBeNull()
    expect(parseResearchCostCap('one')).toBeNull()
    expect(parseResearchCostCap('1e1')).toBeNull()
    expect(parseResearchCostCap('0x10')).toBeNull()
    expect(parseResearchCostCap('.5')).toBe(0.5)
  })

  it('says what is wrong with a limit', () => {
    expect(getResearchCostCapProblem(null, 0.1)).toContain('Enter')
    expect(getResearchCostCapProblem(0.05, 0.101)).toContain('$0.11')
    expect(getResearchCostCapProblem(26, 0.1)).toContain('$25')
    expect(getResearchCostCapProblem(0.5, 0.1)).toBe('')
  })
})

describe('getResearchQuestion', () => {
  it('reads the question of the job and not the newest message', () => {
    const messages = [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Bees' }] },
      { id: 'm2', role: 'user', parts: [{ type: 'text', text: 'Hello' }] },
    ] as UIMessage[]

    expect(getResearchQuestion(messages, 'm1')).toBe('Bees')
    expect(getResearchQuestion(messages, 'gone')).toBe('')
  })
})

describe('deep research progress', () => {
  it('shows what is done next to the limits', () => {
    expect(formatResearchProgress(view))
      .toBe('42 of 120 sources · 18 searches · $0.12 of $0.50')
  })

  it('leaves out a cost it does not know', () => {
    expect(formatResearchProgress({
      ...view,
      progress: { ...progress, searchCalls: 1, hasUnknownCost: true },
    })).toBe('42 of 120 sources · 1 search')
    expect(formatResearchProgress({ ...view, progress: null })).toBe('')
  })

  it('sums up a finished report', () => {
    expect(formatResearchSummary(report))
      .toBe('12 sources · 1 search · $0.12')
    expect(formatResearchSummary({ ...report, hasUnknownCost: true }))
      .toContain('at least $0.12')
  })

  it('explains a report that is not complete', () => {
    expect(getResearchReportNotice(report)).toBe('')
    expect(getResearchReportNotice({ ...report, isTruncated: true }))
      .toContain('cut short')
    expect(getResearchReportNotice({ ...report, isNotesOnly: true }))
      .toContain('research notes')
    expect(getResearchReportNotice({
      ...report, isNotesOnly: true, stopNotice: 'Your Exa key is gone.',
    })).toBe('Your Exa key is gone.')
  })
})
