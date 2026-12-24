import type { LanguageModelUsage } from 'ai'
import { describe, expect, it } from 'vitest'
import { getResearchRequestCostUsd } from '~~/server/utils/research/custom/cost'

const usage = {
  inputTokens: 1_000_000,
  outputTokens: 100_000,
  totalTokens: 1_100_000,
} as LanguageModelUsage
const pricePerMillion = { input: 1, output: 10 }
const gateway = {
  providerId: null,
  gatewayId: 'openrouter' as const,
  modelId: 'vendor/model',
}

describe('getResearchRequestCostUsd', () => {
  it('uses the amount that the gateway billed', () => {
    expect(getResearchRequestCostUsd({
      selection: gateway,
      usage,
      providerMetadata: { openrouter: { usage: { cost: 0.4 } } },
      pricePerMillion,
    })).toBe(0.4)
  })

  it('falls back to the price that was saved with the budget', () => {
    expect(getResearchRequestCostUsd({
      selection: { ...gateway, gatewayId: 'cloudflare' },
      usage,
      providerMetadata: undefined,
      pricePerMillion,
    })).toBe(2)
  })

  it('prices a direct model from the catalog', () => {
    expect(getResearchRequestCostUsd({
      selection: {
        providerId: 'deepseek',
        gatewayId: null,
        modelId: 'deepseek-flash',
      },
      usage,
      providerMetadata: undefined,
      pricePerMillion: null,
    })).toBeGreaterThan(0)
  })

  it('has no cost without a price or without a count of tokens', () => {
    const input = {
      selection: gateway,
      usage,
      providerMetadata: undefined,
      pricePerMillion,
    }

    expect(getResearchRequestCostUsd({ ...input, pricePerMillion: null }))
      .toBeNull()
    expect(getResearchRequestCostUsd({
      ...input,
      usage: {} as LanguageModelUsage,
    })).toBeNull()
  })
})
