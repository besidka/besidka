import { describe, expect, it } from 'vitest'
import type {
  GatewayReasoningEffort,
} from '../../../shared/types/gateways.d'
import type { ToolSwitchKey } from '../../../shared/utils/tool-switches'
import { getReasoningCapability } from '../../../shared/utils/reasoning'
import {
  NO_OFF_TOOLS,
  TOOL_SWITCH_KEYS,
  hasEffortBelowHigh,
  isAlwaysHighReasoning,
  limitReasoningCapability,
  limitReasoningLevel,
  readOffTools,
  resolveGatewayEffort,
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

describe('the effort for a gateway', () => {
  const highOff = off('high-reasoning')
  const levels = ['off', 'low', 'medium', 'high'] as const

  function resolve(
    efforts: GatewayReasoningEffort[],
    defaultEffort?: GatewayReasoningEffort,
  ) {
    return levels.map((level) => {
      return resolveGatewayEffort(level, { efforts, defaultEffort }, highOff)
    })
  }

  it('is the chosen level while nothing is off', () => {
    expect(levels.map((level) => {
      return resolveGatewayEffort(
        level, { efforts: ['high', 'max'], defaultEffort: 'max' }, NO_OFF_TOOLS,
      )
    })).toEqual([undefined, 'low', 'medium', 'high'])
  })

  it('is only lowered for a model without efforts', () => {
    expect(levels.map((level) => {
      return resolveGatewayEffort(level, undefined, highOff)
    })).toEqual([undefined, 'low', 'medium', 'medium'])
  })

  it.each<[
    string,
    GatewayReasoningEffort[],
    GatewayReasoningEffort | undefined,
    Array<GatewayReasoningEffort | undefined>,
  ]>([
    [
      'keeps a default below High',
      ['low', 'medium', 'high'], 'medium',
      [undefined, 'low', 'medium', 'medium'],
    ],
    [
      'stops a model with a high default',
      ['none', 'low', 'medium', 'high'], 'high',
      ['none', 'low', 'medium', 'medium'],
    ],
    [
      'lowers a high default that cannot stop',
      ['low', 'high', 'max'], 'max',
      ['low', 'low', 'low', 'low'],
    ],
    [
      'takes no chance with an unknown default',
      ['minimal', 'medium', 'high'], undefined,
      ['minimal', 'minimal', 'medium', 'medium'],
    ],
    [
      'goes up only below High',
      ['medium', 'high', 'xhigh'], 'high',
      ['medium', 'medium', 'medium', 'medium'],
    ],
    [
      'turns reasoning off when nothing is between',
      ['none', 'high', 'xhigh'], 'xhigh',
      ['none', 'none', 'none', 'none'],
    ],
  ])('%s', (_name, efforts, defaultEffort, expected) => {
    expect(resolve(efforts, defaultEffort)).toEqual(expected)
  })

  it('knows the models that leave no choice', () => {
    expect(isAlwaysHighReasoning(undefined)).toBe(false)
    expect(isAlwaysHighReasoning({ efforts: ['none', 'high'] })).toBe(false)
    expect(isAlwaysHighReasoning({ efforts: ['high', 'xhigh'] })).toBe(true)
    expect(hasEffortBelowHigh(undefined)).toBe(true)
    expect(hasEffortBelowHigh({ efforts: ['none', 'high'] })).toBe(false)
    expect(hasEffortBelowHigh({ efforts: ['minimal', 'high'] })).toBe(true)
  })
})
