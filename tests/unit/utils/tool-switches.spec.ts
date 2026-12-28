import { describe, expect, it } from 'vitest'
import type { ToolSwitchKey } from '../../../shared/utils/tool-switches'
import { getReasoningCapability } from '../../../shared/utils/reasoning'
import {
  NO_OFF_TOOLS,
  TOOL_SWITCH_KEYS,
  limitReasoningCapability,
  limitReasoningLevel,
  readOffTools,
  withoutOffTools,
} from '../../../shared/utils/tool-switches'
import {
  ORGANIZATION_FEATURE_GROUP_KEYS,
} from '../../../shared/utils/organization-features'

const allTools = [
  'web_search', 'web_search_brave', 'web_search_exa', 'image_generation',
] as const

function off(...keys: ToolSwitchKey[]) {
  return new Set(keys)
}

describe('tool switches', () => {
  it('reads what is off', () => {
    expect(readOffTools(() => false).size).toBe(0)
    expect([...readOffTools(key => key === 'web-search')])
      .toEqual(['web-search'])
  })

  it('has a switch in the organization for each key', () => {
    expect(ORGANIZATION_FEATURE_GROUP_KEYS)
      .toEqual(expect.arrayContaining([...TOOL_SWITCH_KEYS]))
  })

  it('leaves out only the tools that are off', () => {
    expect(withoutOffTools(allTools, NO_OFF_TOOLS)).toEqual(allTools)
    expect(withoutOffTools(allTools, off('web-search')))
      .toEqual(['image_generation'])
    expect(withoutOffTools(allTools, off('image-generation')))
      .toEqual(['web_search', 'web_search_brave', 'web_search_exa'])
    expect(withoutOffTools(allTools, off('high-reasoning'))).toEqual(allTools)
  })

  it('lowers only the High level', () => {
    const limited = off('high-reasoning')

    expect((['off', 'low', 'medium', 'high'] as const).map((level) => {
      return limitReasoningLevel(level, limited)
    })).toEqual(['off', 'low', 'medium', 'medium'])
    expect(limitReasoningLevel('high', off('web-search'))).toBe('high')
  })

  it('takes High from the levels of a model', () => {
    const capability = getReasoningCapability({
      reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] },
    })

    expect(limitReasoningCapability(capability, off('high-reasoning')))
      .toMatchObject({ mode: 'levels', levels: ['low', 'medium'] })
    expect(limitReasoningCapability(capability, NO_OFF_TOOLS)).toBe(capability)
    expect(limitReasoningCapability(null, off('high-reasoning'))).toBeNull()
  })

  it('leaves a model that has only High without a choice', () => {
    const onlyHigh = getReasoningCapability({
      reasoning: { mode: 'levels', levels: ['high'] },
    })
    const alwaysHigh = getReasoningCapability({
      reasoning: { mode: 'levels', levels: ['high'], cannotDisable: true },
    })

    expect(limitReasoningCapability(onlyHigh, off('high-reasoning')))
      .toBeNull()
    expect(limitReasoningCapability(alwaysHigh, off('high-reasoning')))
      .toBe(alwaysHigh)
  })
})
