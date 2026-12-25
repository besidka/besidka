import type { ResearchPreset } from '#shared/types/research-custom.d'
import { describe, expect, it } from 'vitest'
import { getResearchCaps } from '#shared/utils/research-custom'
import type { ExternalSearchRates } from '~~/server/utils/ai/external-search-cost'
import {
  estimateNativeFirstRoundUsd,
  estimateResearchCost,
  estimateResearchWritingReserveUsd,
  getAffordableNativeSearches,
  getMinimumResearchCostCapUsd,
  type EstimateResearchCostInput,
} from '~~/server/utils/research/custom/estimate'

const rates: ExternalSearchRates = {
  bravePerSearchUsd: 0.005,
  exaPerSearchUsdByLevel: { lite: 0.004, auto: 0.007, deep: 0.012 },
}

function createInput(
  preset: ResearchPreset = 'standard',
  changes: Partial<EstimateResearchCostInput> = {},
): EstimateResearchCostInput {
  const searchProvider = changes.searchProvider ?? 'exa'

  return {
    caps: getResearchCaps(preset, searchProvider),
    searchProvider,
    rates,
    pageReadUsd: 0.001,
    isHostedSearch: searchProvider === 'native',
    nativeSearchPrice: { usd: 0.01, unit: 'search' },
    pricePerMillion: { input: 0.3, output: 1.2 },
    brief: 'Compare heat pumps for old houses.',
    tokenFamily: 'default',
    ...changes,
  }
}

describe('estimateResearchCost', () => {
  it('counts the chat once and its subject in every request', () => {
    const plain = estimateResearchCost(createInput())
    const inChat = estimateResearchCost(createInput('standard', {
      chatContext: 'User: Tell me about home batteries. '.repeat(100),
    }))
    const added = inChat.inputTokens.high - plain.inputTokens.high

    expect(added).toBeGreaterThan(5000)
    expect(added).toBeLessThan(10_000)
    expect(inChat.outputTokens.high - plain.outputTokens.high).toBe(300)
    expect(estimateResearchCost(createInput('standard', { chatContext: '' })))
      .toEqual(plain)
  })

  it('prices the searches and the page reads of Exa', () => {
    const estimate = estimateResearchCost(createInput('max'))

    expect(estimate.searchUsd).toBeCloseTo(40 * 0.007 + 60 * 0.001)
  })

  it('prices Brave without page reads', () => {
    const estimate = estimateResearchCost(createInput('max', {
      searchProvider: 'brave',
      pageReadUsd: undefined,
    }))

    expect(estimate.searchUsd).toBeCloseTo(40 * 0.005)
    expect(estimate.highUsd).not.toBeNull()
  })

  it('prices the search of the model without page reads', () => {
    const estimate = estimateResearchCost(createInput('max', {
      searchProvider: 'native',
    }))
    const withoutPrice = estimateResearchCost(createInput('max', {
      searchProvider: 'native',
      nativeSearchPrice: { usd: null, unit: 'search' },
    }))

    expect(estimate.searchUsd).toBeCloseTo(40 * 0.01)
    expect(estimate.lowUsd!).toBeLessThan(estimate.highUsd!)
    expect(withoutPrice.highUsd).toBeNull()
  })

  it('prices an answer of Gemini 2.5 once, however often it searches', () => {
    const estimate = estimateResearchCost(createInput('quick', {
      searchProvider: 'native',
      nativeSearchPrice: { usd: 0.035, unit: 'answer' },
    }))

    expect(estimate.searchUsd).toBeCloseTo(4 * 0.035)
  })

  it('counts a search that Besidka runs like one with a key', () => {
    const input = createInput('standard', { searchProvider: 'native' })
    const hosted = estimateResearchCost(input)
    const separate = estimateResearchCost({ ...input, isHostedSearch: false })

    expect(separate.searchUsd).toBe(hosted.searchUsd)
    expect(separate.inputTokens.high).not.toBe(hosted.inputTokens.high)
  })

  it('uses the price of the chosen Exa level', () => {
    const estimate = estimateResearchCost(createInput('quick', {
      searchLevel: 'deep',
    }))

    expect(estimate.searchUsd).toBeCloseTo(12 * 0.012 + 20 * 0.001)
  })

  it('grows with the preset and keeps low under high', () => {
    const estimates = (['quick', 'standard', 'max'] as const).map((preset) => {
      return estimateResearchCost(createInput(preset))
    })

    for (const estimate of estimates) {
      expect(estimate.lowUsd!).toBeLessThan(estimate.highUsd!)
    }

    expect(estimates[0]!.highUsd!).toBeLessThan(estimates[1]!.highUsd!)
    expect(estimates[1]!.highUsd!).toBeLessThan(estimates[2]!.highUsd!)
  })

  it('grows with the reasoning, which is billed as output', () => {
    const levels = ['off', 'low', 'medium', 'high'] as const
    const estimates = levels.map((reasoning) => {
      const input = createInput('quick', { reasoning })

      return {
        ...estimateResearchCost(input),
        reserveUsd: estimateResearchWritingReserveUsd(input),
      }
    })

    expect(estimateResearchCost(createInput('quick')).highUsd)
      .toBe(estimates[0]!.highUsd)

    for (const [index, estimate] of estimates.slice(1).entries()) {
      const previous = estimates[index]!

      expect(estimate.lowUsd!).toBeGreaterThan(previous.lowUsd!)
      expect(estimate.highUsd!).toBeGreaterThan(previous.highUsd!)
      expect(estimate.reserveUsd).toBeGreaterThan(previous.reserveUsd)
      expect(estimate.inputTokens).toEqual(previous.inputTokens)
      expect(estimate.searchUsd).toBe(previous.searchUsd)
    }
  })

  it('stays in the range told to the owner', () => {
    const cheap = estimateResearchCost(createInput('max'))
    const strong = estimateResearchCost(createInput('max', {
      pricePerMillion: { input: 3, output: 15 },
    }))

    expect(cheap.highUsd!).toBeLessThan(1)
    expect(strong.lowUsd!).toBeGreaterThan(1)
    expect(strong.highUsd!).toBeLessThan(7)
  })

  it('counts a Cyrillic brief as more tokens', () => {
    const latin = estimateResearchCost(createInput('quick', {
      brief: 'a'.repeat(4000),
    }))
    const cyrillic = estimateResearchCost(createInput('quick', {
      brief: 'ї'.repeat(4000),
    }))

    expect(cyrillic.inputTokens.high).toBeGreaterThan(latin.inputTokens.high)
  })

  it.each([
    ['the model', { pricePerMillion: null }],
    ['a page read', { pageReadUsd: undefined }],
    [
      'a search',
      {
        rates: {
          ...rates,
          exaPerSearchUsdByLevel: {
            ...rates.exaPerSearchUsdByLevel,
            auto: undefined,
          },
        },
      },
    ],
  ])('has no price when the price of %s is unknown', (_label, changes) => {
    const estimate = estimateResearchCost(createInput('quick', changes))

    expect(estimate.lowUsd).toBeNull()
    expect(estimate.highUsd).toBeNull()
    expect(estimate.inputTokens.high).toBeGreaterThan(0)
  })
})

describe('getAffordableNativeSearches', () => {
  const input = {
    price: { usd: 0.01, unit: 'search' as const },
    pricePerMillion: { input: 1, output: 5 },
    briefTokens: 10,
    limit: 6,
  }

  it('allows the whole limit without a cost cap', () => {
    expect(getAffordableNativeSearches({ ...input, shareUsd: null })).toBe(6)
  })

  it('allows less for a smaller share, down to none', () => {
    const counts = [5, 0.12, 0.001].map((shareUsd) => {
      return getAffordableNativeSearches({ ...input, shareUsd })
    })

    expect(counts[0]).toBe(6)
    expect(counts[1]).toBeGreaterThan(1)
    expect(counts[1]).toBeLessThan(6)
    expect(counts[2]).toBe(0)
  })

  it('allows fewer when the model reasons more', () => {
    const [off, high] = (['off', 'high'] as const).map((reasoning) => {
      return getAffordableNativeSearches({
        ...input,
        pricePerMillion: { input: 1, output: 25 },
        shareUsd: 0.2,
        reasoning,
      })
    })

    expect(high!).toBeLessThan(off!)
  })

  it('asks for a cap that pays for the first round', () => {
    const firstRoundUsd = estimateNativeFirstRoundUsd({
      ...input,
      brief: 'Compare heat pumps.',
      tokenFamily: 'default',
      parallelSegments: 2,
    })
    const cap = getMinimumResearchCostCapUsd({
      estimate: { lowUsd: 0.1, highUsd: 0.5 },
      writingReserveUsd: 0.02,
      firstRoundUsd,
    })

    expect(cap).toBeGreaterThan(firstRoundUsd + 0.02)
    expect(getAffordableNativeSearches({
      ...input,
      shareUsd: (cap * 0.9 - 0.02) / 2,
    })).toBeGreaterThan(0)
  })
})

describe('estimateResearchWritingReserveUsd', () => {
  it('is a part of the whole estimate', () => {
    const input = createInput('quick')
    const reserveUsd = estimateResearchWritingReserveUsd(input)

    expect(reserveUsd).toBeGreaterThan(0)
    expect(reserveUsd).toBeLessThan(estimateResearchCost(input).highUsd!)
  })

  it('is 0 when the price is unknown', () => {
    expect(estimateResearchWritingReserveUsd(
      createInput('quick', { pricePerMillion: null }),
    )).toBe(0)
  })
})
