import type { LanguageModelUsage } from 'ai'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MessageUsage } from '../../../shared/types/message-usage.d'
import type { SearchUsage } from '../../../server/utils/ai/search-usage'
import {
  addImageGenerationCostToUsage,
  addKnowledgeContextUsage,
  addSearchUsage,
  addResearchCostEstimateToUsage,
  buildMessageUsage,
  sumLanguageModelUsages,
  sumMessageUsages,
} from '../../../server/utils/ai/message-usage'

const PRICED_MODEL_ID = 'gpt-5.4'
const PRICED_PROVIDER_ID = 'openai'
const PRICED_MODEL_INPUT_PER_MILLION = 2.5
const PRICED_MODEL_OUTPUT_PER_MILLION = 15
const PRICED_MODEL_CACHE_READ_PER_MILLION = 0.25
const ANTHROPIC_MODEL_ID = 'claude-sonnet-5-5'
const ANTHROPIC_PROVIDER_ID = 'anthropic'
const ANTHROPIC_INPUT_PER_MILLION = 2
const ANTHROPIC_OUTPUT_PER_MILLION = 10
const ANTHROPIC_CACHE_READ_PER_MILLION = 0.1
const ANTHROPIC_CACHE_WRITE_PER_MILLION = 2.5
const UNCACHED_MODEL_ID = 'gpt-4'
const UNCACHED_MODEL_INPUT_PER_MILLION = 30

function createUsage(
  overrides: Partial<LanguageModelUsage> = {},
): LanguageModelUsage {
  return {
    inputTokens: undefined,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: undefined,
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
    totalTokens: undefined,
    ...overrides,
  }
}

describe('buildMessageUsage', () => {
  it('returns undefined for incomplete usage', () => {
    const usage = createUsage()

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result).toBeUndefined()
  })

  it('maps tokens and costs for a known-priced model', () => {
    const usage = createUsage({
      inputTokens: 1000,
      inputTokenDetails: {
        noCacheTokens: 800,
        cacheReadTokens: 200,
        cacheWriteTokens: undefined,
      },
      outputTokens: 500,
      outputTokenDetails: {
        textTokens: 380,
        reasoningTokens: 120,
      },
      totalTokens: 1500,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result).toEqual({
      model: PRICED_MODEL_ID,
      provider: PRICED_PROVIDER_ID,
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      reasoningTokens: 120,
      cachedInputTokens: 200,
      inputCost: (
        800 * PRICED_MODEL_INPUT_PER_MILLION
        + 200 * PRICED_MODEL_CACHE_READ_PER_MILLION
      ) / 1_000_000,
      outputCost: (500 * PRICED_MODEL_OUTPUT_PER_MILLION) / 1_000_000,
    })
  })

  it('prices cache reads and writes at their own rates', () => {
    const usage = createUsage({
      inputTokens: 10_000,
      inputTokenDetails: {
        noCacheTokens: 1_000,
        cacheReadTokens: 7_000,
        cacheWriteTokens: 2_000,
      },
      outputTokens: 400,
      totalTokens: 10_400,
    })

    const result = buildMessageUsage(
      usage,
      ANTHROPIC_MODEL_ID,
      ANTHROPIC_PROVIDER_ID,
    )

    expect(result?.inputTokens).toBe(10_000)
    expect(result?.cachedInputTokens).toBe(7_000)
    expect(result?.cacheWriteTokens).toBe(2_000)
    expect(result?.inputCost).toBeCloseTo(
      (
        1_000 * ANTHROPIC_INPUT_PER_MILLION
        + 7_000 * ANTHROPIC_CACHE_READ_PER_MILLION
        + 2_000 * ANTHROPIC_CACHE_WRITE_PER_MILLION
      ) / 1_000_000,
      12,
    )
    expect(result?.outputCost).toBeCloseTo(
      (400 * ANTHROPIC_OUTPUT_PER_MILLION) / 1_000_000,
      12,
    )
  })

  it('derives the uncached tokens when the SDK leaves them unknown', () => {
    const usage = createUsage({
      inputTokens: 10_000,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: 7_000,
        cacheWriteTokens: 2_000,
      },
      outputTokens: 0,
      totalTokens: 10_000,
    })

    const result = buildMessageUsage(
      usage,
      ANTHROPIC_MODEL_ID,
      ANTHROPIC_PROVIDER_ID,
    )

    expect(result?.inputCost).toBeCloseTo(
      (
        1_000 * ANTHROPIC_INPUT_PER_MILLION
        + 7_000 * ANTHROPIC_CACHE_READ_PER_MILLION
        + 2_000 * ANTHROPIC_CACHE_WRITE_PER_MILLION
      ) / 1_000_000,
      12,
    )
  })

  it('ignores a partial noCacheTokens and derives it from the total', () => {
    const usage = createUsage({
      inputTokens: 10_000,
      inputTokenDetails: {
        noCacheTokens: 300,
        cacheReadTokens: 7_000,
        cacheWriteTokens: 2_000,
      },
      outputTokens: 0,
      totalTokens: 10_000,
    })

    const result = buildMessageUsage(
      usage,
      ANTHROPIC_MODEL_ID,
      ANTHROPIC_PROVIDER_ID,
    )

    expect(result?.inputCost).toBeCloseTo(
      (
        1_000 * ANTHROPIC_INPUT_PER_MILLION
        + 7_000 * ANTHROPIC_CACHE_READ_PER_MILLION
        + 2_000 * ANTHROPIC_CACHE_WRITE_PER_MILLION
      ) / 1_000_000,
      12,
    )
  })

  it('never derives a negative uncached token count', () => {
    const usage = createUsage({
      inputTokens: 100,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: 400,
        cacheWriteTokens: undefined,
      },
      outputTokens: 0,
      totalTokens: 100,
    })

    const result = buildMessageUsage(
      usage,
      ANTHROPIC_MODEL_ID,
      ANTHROPIC_PROVIDER_ID,
    )

    expect(result?.inputCost).toBeCloseTo(
      (400 * ANTHROPIC_CACHE_READ_PER_MILLION) / 1_000_000,
      12,
    )
  })

  it('bills cache writes at the input price when no write rate exists', () => {
    const usage = createUsage({
      inputTokens: 1_000,
      inputTokenDetails: {
        noCacheTokens: 400,
        cacheReadTokens: 200,
        cacheWriteTokens: 400,
      },
      outputTokens: 0,
      totalTokens: 1_000,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result?.inputCost).toBeCloseTo(
      (
        800 * PRICED_MODEL_INPUT_PER_MILLION
        + 200 * PRICED_MODEL_CACHE_READ_PER_MILLION
      ) / 1_000_000,
      12,
    )
  })

  it('bills the whole prompt at the input price for a model with no cache rates', () => {
    const usage = createUsage({
      inputTokens: 1_000,
      inputTokenDetails: {
        noCacheTokens: 600,
        cacheReadTokens: 400,
        cacheWriteTokens: undefined,
      },
      outputTokens: 0,
      totalTokens: 1_000,
    })

    const result = buildMessageUsage(
      usage,
      UNCACHED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result?.inputCost).toBeCloseTo(
      (1_000 * UNCACHED_MODEL_INPUT_PER_MILLION) / 1_000_000,
      12,
    )
  })

  it('omits cacheWriteTokens when the provider reports none', () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result).not.toHaveProperty('cacheWriteTokens')
  })

  it('omits cost fields for an unpriced model', () => {
    const usage = createUsage({
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
    })

    const result = buildMessageUsage(
      usage,
      'unknown-model-xyz',
      PRICED_PROVIDER_ID,
    )

    expect(result?.inputTokens).toBe(1000)
    expect(result?.outputTokens).toBe(500)
    expect(result?.totalTokens).toBe(1500)
    expect(result?.inputCost).toBeUndefined()
    expect(result?.outputCost).toBeUndefined()
  })

  it('coalesces missing totalTokens to inputTokens plus outputTokens', () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: undefined,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result?.totalTokens).toBe(30)
  })

  it('omits reasoningTokens and cachedInputTokens when absent', () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result).not.toHaveProperty('reasoningTokens')
    expect(result).not.toHaveProperty('cachedInputTokens')
    expect(result).not.toHaveProperty('cacheWriteTokens')
  })

  it('never sets totalCost, which only a gateway send path writes', () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    expect(result).not.toHaveProperty('totalCost')
  })

  it('sets totalCost from the 4th argument a gateway send path supplies',
    () => {
      const usage = createUsage({
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
      })

      const result = buildMessageUsage(
        usage,
        'anthropic/claude-opus-5',
        'openrouter',
        0.0042,
      )

      expect(result?.totalCost).toBe(0.0042)
    })

  it('leaves the computed input/output split untouched when a gateway '
    + 'totalCost is supplied for a model that also has curated pricing',
  () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    })

    const result = buildMessageUsage(
      usage,
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
      0.0042,
    )

    expect(result?.totalCost).toBe(0.0042)
    expect(result?.inputCost).toBe(
      (10 * PRICED_MODEL_INPUT_PER_MILLION) / 1_000_000,
    )
    expect(result?.outputCost).toBe(
      (20 * PRICED_MODEL_OUTPUT_PER_MILLION) / 1_000_000,
    )
  })

  it('omitting the 4th argument is byte-identical to passing undefined',
    () => {
      const usage = createUsage({
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
      })

      const withoutArgument = buildMessageUsage(
        usage,
        PRICED_MODEL_ID,
        PRICED_PROVIDER_ID,
      )
      const withUndefined = buildMessageUsage(
        usage,
        PRICED_MODEL_ID,
        PRICED_PROVIDER_ID,
        undefined,
      )

      expect(withUndefined).toEqual(withoutArgument)
      expect(withUndefined).not.toHaveProperty('totalCost')
    })

  it('omits totalCost for an unpriced gateway model rather than '
    + 'fabricating a zero', () => {
    const usage = createUsage({
      inputTokens: 10,
      outputTokens: 20,
      totalTokens: 30,
    })

    const result = buildMessageUsage(
      usage,
      'anthropic/claude-opus-5',
      'openrouter',
    )

    expect(result).not.toHaveProperty('totalCost')
    expect(result).not.toHaveProperty('inputCost')
    expect(result).not.toHaveProperty('outputCost')
  })
})

describe('buildMessageUsage with unreported Gemini 4 cache writes', () => {
  const GEMINI_INPUT_PER_MILLION = 3
  const GEMINI_CACHE_READ_PER_MILLION = 0.15
  const GEMINI_CACHE_WRITE_PER_MILLION = 3.75

  function createRequest(
    inputTokens: number,
    cacheReadTokens?: number,
    cacheWriteTokens?: number,
  ): LanguageModelUsage {
    return createUsage({
      inputTokens,
      outputTokens: 100,
      totalTokens: inputTokens + 100,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens,
        cacheWriteTokens,
      },
    })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-12T00:01:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('bills the uncached input at the write price and marks the cost', () => {
    const result = buildMessageUsage(
      createRequest(10_000, 6_000),
      'gemini-4-neon',
      'google',
    )

    expect(result?.cacheWriteTokens).toBe(4_000)
    expect(result?.costEstimated).toBe(true)
    expect(result?.inputCost).toBeCloseTo((
      6_000 * GEMINI_CACHE_READ_PER_MILLION
      + 4_000 * GEMINI_CACHE_WRITE_PER_MILLION
    ) / 1_000_000, 10)
  })

  it('changes nothing before 2027-01-12', () => {
    vi.setSystemTime(new Date('2027-01-11T23:59:00Z'))

    const result = buildMessageUsage(
      createRequest(10_000),
      'gemini-4-neon',
      'google',
    )

    expect(result).not.toHaveProperty('cacheWriteTokens')
    expect(result).not.toHaveProperty('costEstimated')
    expect(result?.inputCost).toBeCloseTo(
      10_000 * GEMINI_INPUT_PER_MILLION / 1_000_000,
      10,
    )
  })

  it.each([
    [4_095, undefined],
    [4_096, 4_096],
  ])('estimates %i input tokens as %s written', (inputTokens, written) => {
    const result = buildMessageUsage(
      createRequest(inputTokens),
      'gemini-4-neon',
      'google',
    )

    expect(result?.cacheWriteTokens).toBe(written)
    expect(result?.costEstimated).toBe(written ? true : undefined)
  })

  it('applies the 4,096 floor to each step of a tool loop', () => {
    const requests = [
      createRequest(3_000),
      createRequest(4_000),
      createRequest(5_000, 1_000),
    ]
    const result = buildMessageUsage(
      sumLanguageModelUsages(requests),
      'gemini-4-neon',
      'google',
      undefined,
      requests,
    )

    expect(result?.inputTokens).toBe(12_000)
    expect(result?.cacheWriteTokens).toBe(4_000)
    expect(result?.inputCost).toBeCloseTo((
      7_000 * GEMINI_INPUT_PER_MILLION
      + 1_000 * GEMINI_CACHE_READ_PER_MILLION
      + 4_000 * GEMINI_CACHE_WRITE_PER_MILLION
    ) / 1_000_000, 10)
  })

  it('keeps a count the provider reports', () => {
    const result = buildMessageUsage(
      createRequest(10_000, 0, 2_000),
      'gemini-4-neon',
      'google',
    )

    expect(result?.cacheWriteTokens).toBe(2_000)
    expect(result).not.toHaveProperty('costEstimated')
  })

  it('skips a request that was sent with cache writes off', () => {
    const requests = [
      createRequest(10_000, 6_000),
      createRequest(8_000, 0, 0),
    ]
    const result = buildMessageUsage(
      sumLanguageModelUsages(requests),
      'gemini-4-neon',
      'google',
      undefined,
      requests,
    )

    expect(result?.cacheWriteTokens).toBe(4_000)
    expect(result?.costEstimated).toBe(true)
    expect(result?.inputCost).toBeCloseTo((
      8_000 * GEMINI_INPUT_PER_MILLION
      + 6_000 * GEMINI_CACHE_READ_PER_MILLION
      + 4_000 * GEMINI_CACHE_WRITE_PER_MILLION
    ) / 1_000_000, 10)
  })

  it.each([
    ['gemini-3.8-flash', 'google'],
    [ANTHROPIC_MODEL_ID, ANTHROPIC_PROVIDER_ID],
  ])('never estimates writes for %s', (modelId, providerId) => {
    const result = buildMessageUsage(
      createRequest(10_000),
      modelId,
      providerId,
    )

    expect(result).not.toHaveProperty('cacheWriteTokens')
    expect(result).not.toHaveProperty('costEstimated')
  })
})

describe('addImageGenerationCostToUsage', () => {
  it('adds the image cost onto an existing outputCost', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      }),
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    const result = addImageGenerationCostToUsage(usage, 0.067)

    expect(result?.outputCost).toBeCloseTo(
      (500 * PRICED_MODEL_OUTPUT_PER_MILLION) / 1_000_000 + 0.067,
    )
  })

  it('adds the image cost even when there is no text outputCost', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      }),
      'unknown-model-xyz',
      PRICED_PROVIDER_ID,
    )

    const result = addImageGenerationCostToUsage(usage, 0.067)

    expect(result?.outputCost).toBe(0.067)
  })

  it('returns usage unchanged when no image was generated', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      }),
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    const result = addImageGenerationCostToUsage(usage, undefined)

    expect(result).toEqual(usage)
  })

  it('returns undefined unchanged when usage itself is undefined', () => {
    const result = addImageGenerationCostToUsage(undefined, 0.067)

    expect(result).toBeUndefined()
  })
})

describe('addSearchUsage', () => {
  const querySearch: SearchUsage = {
    units: 3,
    billingUnit: 'query',
    cost: 0.036,
    googleQueries: 3,
    googleGroundedSteps: 1,
  }
  const groundedPromptSearch: SearchUsage = {
    units: 2,
    billingUnit: 'grounded-prompt',
    cost: 0.08,
    googleQueries: 3,
    googleGroundedSteps: 2,
  }

  function buildBaseUsage() {
    return buildMessageUsage(
      createUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      }),
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )
  }

  it('attaches search fields while leaving cost/estimate fields untouched', () => {
    const usage = buildBaseUsage()
    const outputCostBefore = usage?.outputCost
    const inputCostBefore = usage?.inputCost

    const result = addSearchUsage(usage, querySearch)

    expect(result?.searchUnits).toBe(3)
    expect(result?.searchBillingUnit).toBe('query')
    expect(result?.searchCost).toBe(0.036)
    expect(result?.outputCost).toBe(outputCostBefore)
    expect(result?.inputCost).toBe(inputCostBefore)
    expect(result?.costEstimated).toBeUndefined()
  })

  it('records the count with no searchCost key when cost is undefined', () => {
    const usage = buildBaseUsage()

    const result = addSearchUsage(usage, { ...querySearch, cost: undefined })

    expect(result?.searchUnits).toBe(3)
    expect(result && 'searchCost' in result).toBe(false)
  })

  it('records a grounded-prompt search as its own billing unit', () => {
    const usage = buildBaseUsage()

    const result = addSearchUsage(usage, groundedPromptSearch)

    expect(result?.searchUnits).toBe(2)
    expect(result?.searchBillingUnit).toBe('grounded-prompt')
  })

  it('records a search-unit search from Anthropic/OpenAI', () => {
    const usage = buildBaseUsage()
    const webSearch: SearchUsage = {
      units: 4,
      billingUnit: 'search',
      cost: 0.04,
      googleQueries: undefined,
      googleGroundedSteps: undefined,
    }

    const result = addSearchUsage(usage, webSearch)

    expect(result?.searchUnits).toBe(4)
    expect(result?.searchBillingUnit).toBe('search')
    expect(result?.searchCost).toBe(0.04)
  })

  it('sets searchProvider when the search usage carries one', () => {
    const usage = buildBaseUsage()
    const braveSearch: SearchUsage = {
      units: 1,
      billingUnit: 'search',
      cost: 0.005,
      googleQueries: undefined,
      googleGroundedSteps: undefined,
      provider: 'brave',
    }

    const result = addSearchUsage(usage, braveSearch)

    expect(result?.searchProvider).toBe('brave')
  })

  it('omits searchProvider when the search usage does not carry one', () => {
    const usage = buildBaseUsage()

    const result = addSearchUsage(usage, querySearch)

    expect(result && 'searchProvider' in result).toBe(false)
  })

  it('returns usage unchanged for undefined usage', () => {
    const result = addSearchUsage(undefined, querySearch)

    expect(result).toBeUndefined()
  })

  it('returns usage unchanged for undefined search', () => {
    const usage = buildBaseUsage()

    const result = addSearchUsage(usage, undefined)

    expect(result).toEqual(usage)
  })

  it('records a zero search unit count with no cost key when units is zero', () => {
    const usage = buildBaseUsage()
    const zeroSearch: SearchUsage = {
      units: 0,
      billingUnit: 'query',
      cost: undefined,
      googleQueries: 0,
      googleGroundedSteps: 1,
    }

    const result = addSearchUsage(usage, zeroSearch)

    expect(result?.searchUnits).toBe(0)
    expect(result?.searchBillingUnit).toBe('query')
    expect(result && 'searchCost' in result).toBe(false)
  })
})

describe('addResearchCostEstimateToUsage', () => {
  it('fills in the midpoint task estimate for a Google deep research usage with totals-only tokens', () => {
    const usage = buildMessageUsage(
      createUsage({ totalTokens: 1130546 }),
      'deep-research-preview-04-2026',
      'google',
    )

    const result = addResearchCostEstimateToUsage(
      usage,
      'deep-research-preview-04-2026',
    )

    expect(result?.outputCost).toBe(2)
    expect(result?.costEstimated).toBe(true)
  })

  it('leaves an OpenAI deep research usage with a real computed cost unchanged', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 49052,
        outputTokens: 35610,
        totalTokens: 84662,
      }),
      'o4-mini-deep-research',
      'openai',
    )

    const result = addResearchCostEstimateToUsage(
      usage,
      'o4-mini-deep-research',
    )

    expect(result).toEqual(usage)
  })

  it('is a no-op for a regular non-research model', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
      }),
      PRICED_MODEL_ID,
      PRICED_PROVIDER_ID,
    )

    const result = addResearchCostEstimateToUsage(usage, PRICED_MODEL_ID)

    expect(result).toEqual(usage)
  })

  it('overwrites a fake $0 caused by an unknown split on a priced research model', () => {
    const usage = buildMessageUsage(
      createUsage({
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 1000,
      }),
      'o4-mini-deep-research',
      'openai',
    )

    expect(usage?.outputCost).toBe(0)

    const result = addResearchCostEstimateToUsage(
      usage,
      'o4-mini-deep-research',
    )

    expect(result?.outputCost).toBe(1)
    expect(result?.costEstimated).toBe(true)
  })

  it('returns undefined unchanged when usage itself is undefined', () => {
    const result = addResearchCostEstimateToUsage(
      undefined,
      'deep-research-preview-04-2026',
    )

    expect(result).toBeUndefined()
  })
})

describe('totalCost passthrough', () => {
  function buildGatewayUsage(): MessageUsage {
    return {
      model: 'openai/gpt-5',
      provider: 'openrouter',
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      totalCost: 0.42,
    }
  }

  it('addSearchUsage preserves a blended totalCost a gateway send already '
    + 'wrote, since it never derives its own decomposition', () => {
    const usage = buildGatewayUsage()
    const braveSearch: SearchUsage = {
      units: 1,
      billingUnit: 'search',
      cost: 0.005,
      googleQueries: undefined,
      googleGroundedSteps: undefined,
      provider: 'brave',
    }

    const result = addSearchUsage(usage, braveSearch)

    expect(result?.totalCost).toBe(0.42)
    expect(result?.searchCost).toBe(0.005)
  })

  it('addImageGenerationCostToUsage preserves a blended totalCost '
    + 'untouched', () => {
    const usage = buildGatewayUsage()

    const result = addImageGenerationCostToUsage(usage, 0.067)

    expect(result?.totalCost).toBe(0.42)
  })
})

describe('addKnowledgeContextUsage', () => {
  const baseUsage: MessageUsage = {
    model: PRICED_MODEL_ID,
    provider: PRICED_PROVIDER_ID,
    inputTokens: 5000,
    outputTokens: 700,
    totalTokens: 5700,
  }

  function step(inputTokens?: number, outputTokens?: number) {
    return { usage: createUsage({ inputTokens, outputTokens }) }
  }

  it('records the first step input, the last step output and the knowledge '
    + 'tokens without touching the billed totals', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [step(900, 15), step(1800, 60)],
      knowledgeTokens: 4200,
    })

    expect(result).toEqual({
      ...baseUsage,
      knowledgeTokens: 4200,
      firstStepInputTokens: 900,
      lastStepOutputTokens: 60,
    })
  })

  it('takes the last step output from the continuation call when one ran',
    () => {
      const loopSteps = [step(900, 15), step(1400, 20)]
      const continuationSteps = [step(2100, 333)]

      const result = addKnowledgeContextUsage(baseUsage, {
        steps: [...loopSteps, ...continuationSteps],
        knowledgeTokens: 0,
      })

      expect(result?.firstStepInputTokens).toBe(900)
      expect(result?.lastStepOutputTokens).toBe(333)
      expect(result?.inputTokens).toBe(5000)
      expect(result?.outputTokens).toBe(700)
    })

  it('records a zero knowledge total as 0, not as absent', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [step(10, 5)],
      knowledgeTokens: 0,
    })

    expect(result?.knowledgeTokens).toBe(0)
  })

  it('leaves a step field unset when the provider reported no count', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [step(undefined, 40), step(120, undefined)],
      knowledgeTokens: 7,
    })

    expect(result).toEqual({ ...baseUsage, knowledgeTokens: 7 })
    expect(result).not.toHaveProperty('firstStepInputTokens')
    expect(result).not.toHaveProperty('lastStepOutputTokens')
  })

  it('records only the knowledge tokens when there are no steps', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [],
      knowledgeTokens: 11,
    })

    expect(result).toEqual({ ...baseUsage, knowledgeTokens: 11 })
  })

  it('records the knowledge mode the send used when given', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [step(10, 5)],
      knowledgeTokens: 0,
      knowledgeMode: 'search',
    })

    expect(result?.knowledgeMode).toBe('search')
  })

  it('leaves the knowledge mode unset when none is given', () => {
    const result = addKnowledgeContextUsage(baseUsage, {
      steps: [step(10, 5)],
      knowledgeTokens: 3,
    })

    expect(result).not.toHaveProperty('knowledgeMode')
  })

  it('returns undefined when there is no usage to extend', () => {
    expect(addKnowledgeContextUsage(undefined, {
      steps: [step(1, 1)],
      knowledgeTokens: 1,
    })).toBeUndefined()
  })
})

describe('sumMessageUsages', () => {
  const first: MessageUsage = {
    model: 'gpt-5-mini',
    provider: 'openai',
    inputTokens: 100,
    outputTokens: 20,
    totalTokens: 120,
    inputCost: 0.1,
    knowledgeTokens: 40,
    firstStepInputTokens: 100,
    searchUnits: 1,
    searchCost: 0.01,
    searchProvider: 'brave',
    searchBillingUnit: 'search',
  }
  const second: MessageUsage = {
    model: 'gpt-5-mini',
    provider: 'openai',
    inputTokens: 150,
    outputTokens: 30,
    totalTokens: 180,
    inputCost: 0.2,
    outputCost: 0.05,
    lastStepOutputTokens: 30,
  }

  it('adds tokens and costs and keeps first-request measurements', () => {
    expect(sumMessageUsages(first, second)).toEqual({
      model: 'gpt-5-mini',
      provider: 'openai',
      inputTokens: 250,
      outputTokens: 50,
      totalTokens: 300,
      inputCost: expect.closeTo(0.3, 10),
      outputCost: 0.05,
      knowledgeTokens: 40,
      firstStepInputTokens: 100,
      lastStepOutputTokens: 30,
      searchUnits: 1,
      searchCost: 0.01,
      searchProvider: 'brave',
      searchBillingUnit: 'search',
    })
  })

  it('returns whichever side exists', () => {
    expect(sumMessageUsages(null, second)).toBe(second)
    expect(sumMessageUsages(first, undefined)).toBe(first)
    expect(sumMessageUsages(undefined, undefined)).toBeUndefined()
  })
})
