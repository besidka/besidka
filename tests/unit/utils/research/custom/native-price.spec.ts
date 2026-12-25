import { describe, expect, it } from 'vitest'
import {
  getNativeSearchCostUsd,
  resolveNativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'

const config = {
  anthropicWebSearchCostPerThousandSearchesUsd: '10',
  openaiWebSearchCostPerThousandCallsUsd: '10',
  deepseekSearchCostPerThousandRequestsUsd: '4',
  googleSearchCostPerThousandQueriesUsd: '14',
  googleSearchCostPerThousandGroundedPromptsUsd: '35',
  xaiWebSearchCostPerThousandCallsUsd: '5',
  qwenWebSearchCostPerThousandCallsUsd: '10',
  moonshotSearchCostPerThousandRequestsUsd: '3',
}

describe('resolveNativeSearchPrice', () => {
  it.each([
    ['anthropic', 'claude-haiku-5-5', 0.01, 'search'],
    ['openai', 'gpt-5.4-mini', 0.01, 'search'],
    ['google', 'gemini-3-flash', 0.014, 'search'],
    ['google', 'gemini-2.5-flash-lite', 0.035, 'answer'],
    ['xai', 'grok-4', 0.005, 'search'],
    ['qwen', 'qwen4-max', 0.01, 'search'],
    ['deepseek', 'deepseek-flash', 0.004, 'search'],
    ['moonshotai', 'kimi-k2', 0.003, 'search'],
  ] as const)('knows the price of %s %s', (providerId, modelId, usd, unit) => {
    const price = resolveNativeSearchPrice(config, { providerId, modelId })

    expect(price.usd).toBeCloseTo(usd)
    expect(price.unit).toBe(unit)
  })

  it('has no price without a rate or a provider', () => {
    expect(resolveNativeSearchPrice({}, {
      providerId: 'xai',
      modelId: 'grok-4',
    }).usd).toBeNull()
    expect(resolveNativeSearchPrice(config, {
      providerId: null,
      modelId: 'x',
    }).usd).toBeNull()
  })
})

describe('getNativeSearchCostUsd', () => {
  it('counts searches, or one answer', () => {
    expect(getNativeSearchCostUsd({ usd: 0.01, unit: 'search' }, 3))
      .toBeCloseTo(0.03)
    expect(getNativeSearchCostUsd({ usd: 0.035, unit: 'answer' }, 3))
      .toBe(0.035)
    expect(getNativeSearchCostUsd({ usd: 0.035, unit: 'answer' }, 0)).toBe(0)
    expect(getNativeSearchCostUsd({ usd: null, unit: 'search' }, 3)).toBeNull()
  })
})
