import { describe, expect, it } from 'vitest'
import { providers } from '~~/providers'
import { DIRECT_MODEL_PROVIDER_ORDER } from '~~/server/utils/ai/resolve-cheapest-model'
import { getModel } from '#shared/utils/model'
import {
  QWEN_RESPONSES_SEARCH_MODEL_IDS,
  RESEARCH_PRESETS,
  RESEARCH_PRESET_CAPS,
  getResearchCaps,
  getSuggestedResearchCostCapUsd,
  hasNativeResearchSearch,
  isCustomResearchModel,
  isHostedResearchSearch,
  resolveResearchReasoning,
  resolveResearchSearchProvider,
  resolveResearchSettings,
} from '#shared/utils/research-custom'

describe('research presets', () => {
  it('grow with the number of sources and stay inside the hard limit', () => {
    const caps = RESEARCH_PRESETS.map((preset) => {
      return RESEARCH_PRESET_CAPS[preset]
    })

    expect(caps.map(entry => entry.sources)).toEqual([60, 120, 200])

    for (const entry of caps) {
      expect(entry.wallClockMs).toBeLessThan(entry.hardWallClockMs)
      expect(entry.hardWallClockMs).toBeLessThanOrEqual(15 * 60 * 1000)
    }
  })

  it('get more time for more reasoning, in whole minutes', () => {
    const minutes = (['off', 'low', 'medium', 'high'] as const).map((level) => {
      const caps = getResearchCaps('quick', 'exa', level)

      return [caps.wallClockMs / 60_000, caps.hardWallClockMs / 60_000]
    })

    expect(minutes[1]).toEqual(minutes[0])
    expect(minutes[3]).toEqual([6, 14])
    expect(minutes[2]![1]).toBeGreaterThan(minutes[1]![1]!)
    expect(minutes.flat().every(Number.isInteger)).toBe(true)
    expect(getResearchCaps('max', 'exa', 'high').hardWallClockMs)
      .toBe(23 * 60_000)
  })

  it('read pages only with Exa', () => {
    expect(getResearchCaps('standard', 'brave').pageReads).toBe(0)
    expect(getResearchCaps('standard', 'native').pageReads).toBe(0)
    expect(getResearchCaps('standard', 'exa').pageReads).toBe(40)
  })
})

describe('resolveResearchReasoning', () => {
  function resolveDirect(
    requested: 'off' | 'low' | 'high' | undefined,
    modelId: string,
  ) {
    const { model, provider } = getModel(modelId)

    return resolveResearchReasoning(requested, {
      providerId: provider?.id,
      model,
    })
  }

  it('keeps the level of the user', () => {
    expect(resolveDirect('high', 'claude-haiku-5-5')).toBe('high')
    expect(resolveDirect('off', 'claude-haiku-5-5')).toBe('off')
  })

  it('uses low where OpenAI would pick its own default', () => {
    expect(resolveDirect('off', 'gpt-5.4-mini')).toBe('low')
  })

  it('has no level without a request or a choice', () => {
    expect(resolveDirect(undefined, 'claude-haiku-5-5')).toBeNull()
    expect(resolveResearchReasoning('high', {
      providerId: 'anthropic',
      model: {},
    })).toBeNull()
  })

  it('stays under High when it is off', () => {
    const { model, provider } = getModel('claude-haiku-5-5')
    const offTools = new Set(['high-reasoning'] as const)

    expect(resolveResearchReasoning('high', {
      providerId: provider?.id, model,
    }, offTools)).toBe('medium')
    expect(resolveResearchReasoning('high', {
      gatewayId: 'openrouter', supportsReasoning: true,
    }, offTools)).toBe('medium')
  })

  it('follows what the gateway can forward', () => {
    expect(resolveResearchReasoning('high', {
      gatewayId: 'openrouter',
      supportsReasoning: true,
    })).toBe('high')
    expect(resolveResearchReasoning('high', {
      gatewayId: 'openrouter',
      supportsReasoning: false,
    })).toBeNull()
    expect(resolveResearchReasoning('high', {
      gatewayId: 'cloudflare-ai-gateway',
      supportsReasoning: true,
    })).toBeNull()
  })
})

describe('resolveResearchSettings', () => {
  it('has defaults for a user who saved nothing', () => {
    expect(resolveResearchSettings(null)).toEqual({
      preset: 'standard',
      searchProvider: null,
    })
  })

  it('keeps known values and drops unknown ones', () => {
    expect(resolveResearchSettings({
      preset: 'max',
      searchProvider: 'brave',
    })).toEqual({ preset: 'max', searchProvider: 'brave' })
    expect(resolveResearchSettings({
      preset: 'huge',
      searchProvider: 'bing',
    } as never)).toEqual({ preset: 'standard', searchProvider: null })
  })
})

describe('resolveResearchSearchProvider', () => {
  it('prefers Exa when the user made no choice', () => {
    expect(resolveResearchSearchProvider(null, new Set(['brave', 'exa'])))
      .toBe('exa')
    expect(resolveResearchSearchProvider(null, new Set(['brave'])))
      .toBe('brave')
  })

  it('follows the choice only while its key exists', () => {
    expect(resolveResearchSearchProvider('brave', new Set(['brave', 'exa'])))
      .toBe('brave')
    expect(resolveResearchSearchProvider('brave', new Set(['exa'])))
      .toBe('exa')
  })

  it('has no provider without a key', () => {
    expect(resolveResearchSearchProvider('exa', new Set())).toBeNull()
  })
})

describe('hasNativeResearchSearch', () => {
  const claude = getModel('claude-haiku-5-5').model!

  it('needs a direct model that can search', () => {
    expect(hasNativeResearchSearch(claude, 'anthropic')).toBe(true)
    expect(hasNativeResearchSearch({ ...claude, tools: [] }, 'anthropic'))
      .toBe(false)
    expect(hasNativeResearchSearch(claude, null)).toBe(false)
    expect(hasNativeResearchSearch(claude, 'openrouter')).toBe(false)
  })

  it.each(providers.map(provider => [provider.id, provider] as const))(
    'covers every current %s model that searches in the chat',
    (providerId, provider) => {
      const missing = provider.models.filter((model) => {
        return isCustomResearchModel(model)
          && model.tools.includes('web_search')
          && !hasNativeResearchSearch(model, providerId)
      })

      expect(missing.map(model => model.id))
        .toEqual(providerId === 'qwen' ? ['qwen3.6-27b'] : [])
    },
  )

  it('knows only Qwen models of the catalog', () => {
    const qwen = providers.find(provider => provider.id === 'qwen')!
    const known = new Set(qwen.models.map(model => model.id))

    expect([...QWEN_RESPONSES_SEARCH_MODEL_IDS].filter((modelId) => {
      return !known.has(modelId)
    })).toEqual([])
  })

  it('tells a search inside the answer from a separate one', () => {
    expect(isHostedResearchSearch('native', 'openai')).toBe(true)
    expect(isHostedResearchSearch('native', 'deepseek')).toBe(false)
    expect(isHostedResearchSearch('exa', 'openai')).toBe(false)
  })

  it('is the last choice, after the keys of the user', () => {
    expect(resolveResearchSearchProvider(null, new Set(['native', 'brave'])))
      .toBe('brave')
    expect(resolveResearchSearchProvider(null, new Set(['native'])))
      .toBe('native')
    expect(resolveResearchSearchProvider('native', new Set(['exa'])))
      .toBe('exa')
  })
})

describe('getSuggestedResearchCostCapUsd', () => {
  it.each([
    [0.01, 0.05],
    [0.31, 0.35],
    [0.35, 0.35],
    [2.501, 2.55],
    [90, 25],
  ])('turns %s into %s', (highUsd, capUsd) => {
    expect(getSuggestedResearchCostCapUsd({ highUsd })).toBe(capUsd)
  })

  it('suggests nothing when the price is unknown', () => {
    expect(getSuggestedResearchCostCapUsd({ highUsd: null })).toBeNull()
  })
})

describe('models for custom deep research', () => {
  it('belong to a provider that the server can call directly', () => {
    const providerIds = providers
      .filter(({ models }) => models.some(isCustomResearchModel))
      .map(provider => provider.id)

    expect(providerIds.length).toBeGreaterThan(3)
    expect(DIRECT_MODEL_PROVIDER_ORDER)
      .toEqual(expect.arrayContaining(providerIds))
  })
})
