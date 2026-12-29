import type { ModelPrice } from '#shared/types/providers.d'
import { describe, expect, it } from 'vitest'
import {
  formatOfferAmount,
  getHighestCost,
  getHighestGatewayRates,
  getHighestModelRates,
  getOrdinaryMessageHold,
} from '#shared/utils/free-access-limits'

const PRICE: ModelPrice = {
  tokens: 1_000_000,
  input: 'from $1.00',
  output: 'from $2.00',
  cacheWrite: 1.25,
  cacheRead: 0.1,
  longPrompt: [
    { from: 1000, inputFactor: 2, outputFactor: 1.5 },
    { from: 5000, inputFactor: 4, outputFactor: 3 },
  ],
}

describe('the highest price of a token', () => {
  it.each([
    [999, 1.25, 2],
    [1000, 2.5, 3],
    [9000, 5, 6],
  ])('follows the length of the prompt: %i tokens', (tokens, input, output) => {
    const rates = getHighestModelRates(PRICE, tokens)!

    expect(rates.input * 1_000_000).toBeCloseTo(input, 9)
    expect(rates.output * 1_000_000).toBeCloseTo(output, 9)
  })

  it.each([
    { input: '' }, { output: 'Free' }, { tokens: 1000 },
  ])('is not known for %j', (change) => {
    expect(getHighestModelRates({ ...PRICE, ...change }, 0)).toBeNull()
  })

  it('takes the highest step of a gateway', () => {
    const pricing = {
      input: '0.000001',
      output: '0.000002',
      highest: [
        { from: 0, input: 0.000002, output: 0.000002 },
        { from: 200, input: 0.000004, output: 0.000009 },
      ],
    }

    expect(getHighestGatewayRates(pricing, 100))
      .toEqual({ input: 0.000002, output: 0.000002 })
    expect(getHighestGatewayRates(pricing, 200))
      .toEqual({ input: 0.000004, output: 0.000009 })
  })

  it.each([
    undefined,
    { input: '0.000001' },
    { input: '-1', output: '-1' },
    { input: '0.000001', output: '0.000002', request: '0.01' },
    { input: '0.000001', output: '0.000002', variesByProvider: true as const },
  ])('is not known at a gateway for %j', (pricing) => {
    expect(getHighestGatewayRates(pricing, 0)).toBeNull()
  })
})

it('counts an answer of the longest length unless it is told', () => {
  const rates = { input: 0.001, output: 0.01 }

  expect(getHighestCost(rates, 10, 2)).toBeCloseTo(0.03, 9)
  expect(getHighestCost(rates, 0)).toBeCloseTo(160, 9)
  expect(getOrdinaryMessageHold(() => rates)).toBeCloseTo(220, 9)
  expect(getOrdinaryMessageHold(() => null)).toBeNull()
})

it('fits into a limit of the same amount', () => {
  const rates = { input: 0.0000001, output: 0.0000002 }

  expect(getHighestCost(rates, 1, 1)).toBe(0.0000003)
})

it.each([
  [0.05, '$0.05'], [12.5, '$12.50'], [0.004, '$0.004'], [2000, '$2,000.00'],
])('never writes a small amount as zero: %d', (amount, text) => {
  expect(formatOfferAmount(amount)).toBe(text)
})
