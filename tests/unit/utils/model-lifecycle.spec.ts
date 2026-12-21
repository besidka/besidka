import { describe, expect, it } from 'vitest'
import type {
  Model,
  ModelPriceChange,
  Providers,
} from '#shared/types/providers.d'
import {
  findActivePriceChange,
  findUpcomingPriceChange,
  isModelLegacy,
  isModelRetired,
  utcDateToday,
  withActivePrice,
  withActivePrices,
} from '#shared/utils/model-lifecycle'

const decemberThirtyFirst = new Date('2026-12-31T23:59:59Z')
const januaryFirst = new Date('2027-01-01T00:00:00Z')

function createModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'test-model',
    name: 'Test Model',
    description: '',
    contextLength: 1_000_000,
    maxOutputTokens: 65_536,
    price: {
      tokens: 1_000_000,
      input: '$0.75',
      output: '$3.75',
      cacheRead: 0.075,
    },
    priceTier: '$$',
    modalities: { input: ['text'], output: ['text'] },
    tools: [],
    toolCall: true,
    ...overrides,
  }
}

const raisedPrice: ModelPriceChange = {
  from: '2027-01-01',
  price: {
    tokens: 1_000_000,
    input: '$1.50',
    output: '$7.50',
    cacheRead: 0.15,
  },
  priceTier: '$$',
}

describe('utcDateToday', () => {
  it('reads the day in UTC, not in the local time zone', () => {
    expect(utcDateToday(new Date('2026-12-31T23:30:00-05:00')))
      .toBe('2027-01-01')
  })
})

describe('isModelRetired', () => {
  it('is false without a retirement date', () => {
    expect(isModelRetired({}, januaryFirst)).toBe(false)
  })

  it('is false the day before the retirement date', () => {
    expect(isModelRetired({ retiredAt: '2027-01-01' }, decemberThirtyFirst))
      .toBe(false)
  })

  it('is true from the start of the retirement day in UTC', () => {
    expect(isModelRetired({ retiredAt: '2027-01-01' }, januaryFirst))
      .toBe(true)
  })

  it('reads a full timestamp as its UTC day', () => {
    expect(isModelRetired(
      { retiredAt: '2027-01-01T12:00:00Z' },
      januaryFirst,
    )).toBe(true)
  })

  it('ignores a date it cannot read', () => {
    expect(isModelRetired({ retiredAt: 'soon' }, januaryFirst)).toBe(false)
  })
})

describe('isModelLegacy', () => {
  it('is true for a deprecated model before any date', () => {
    expect(isModelLegacy({ status: 'deprecated' }, decemberThirtyFirst))
      .toBe(true)
  })

  it('turns an active model legacy on its retirement day', () => {
    const model = { retiredAt: '2027-01-01' }

    expect(isModelLegacy(model, decemberThirtyFirst)).toBe(false)
    expect(isModelLegacy(model, januaryFirst)).toBe(true)
  })

  it('keeps beta and alpha models available', () => {
    expect(isModelLegacy({ status: 'beta' }, januaryFirst)).toBe(false)
    expect(isModelLegacy({ status: 'alpha' }, januaryFirst)).toBe(false)
  })
})

describe('dated price changes', () => {
  const changes = [
    { from: '2027-06-01' },
    { from: '2027-01-01' },
    { from: '2027-03-01' },
  ]

  it('finds no active change while every change is ahead', () => {
    expect(findActivePriceChange(changes, decemberThirtyFirst)).toBeNull()
  })

  it('finds the newest change that has started, in any order', () => {
    expect(findActivePriceChange(changes, new Date('2027-04-15T00:00:00Z')))
      .toEqual({ from: '2027-03-01' })
  })

  it('finds the next change after today, in any order', () => {
    expect(findUpcomingPriceChange(changes, decemberThirtyFirst))
      .toEqual({ from: '2027-01-01' })
    expect(findUpcomingPriceChange(changes, januaryFirst))
      .toEqual({ from: '2027-03-01' })
  })

  it('handles a model with no changes', () => {
    expect(findActivePriceChange(undefined, januaryFirst)).toBeNull()
    expect(findUpcomingPriceChange([], januaryFirst)).toBeNull()
  })
})

describe('withActivePrice', () => {
  it('returns the same model before its price changes', () => {
    const model = createModel({ priceChanges: [raisedPrice] })

    expect(withActivePrice(model, decemberThirtyFirst)).toBe(model)
  })

  it('swaps in the new price and tier from the change day', () => {
    const model = createModel({
      priceChanges: [{ ...raisedPrice, priceTier: '$$$' }],
    })
    const priced = withActivePrice(model, januaryFirst)

    expect(priced.price).toEqual(raisedPrice.price)
    expect(priced.priceTier).toBe('$$$')
    expect(priced.priceChanges).toEqual(model.priceChanges)
    expect(model.price.input).toBe('$0.75')
  })
})

describe('withActivePrices', () => {
  it('keeps unchanged providers and models by identity', () => {
    const plainModel = createModel({ id: 'plain' })
    const changingModel = createModel({
      id: 'changing',
      priceChanges: [raisedPrice],
    })
    const plainProvider = { id: 'plain', name: 'Plain', models: [plainModel] }
    const changingProvider = {
      id: 'changing',
      name: 'Changing',
      models: [plainModel, changingModel],
    }
    const source: Providers = [plainProvider, changingProvider]

    expect(withActivePrices(source, decemberThirtyFirst)[1])
      .toBe(changingProvider)

    const priced = withActivePrices(source, januaryFirst)

    expect(priced[0]).toBe(plainProvider)
    expect(priced[1]).not.toBe(changingProvider)
    expect(priced[1]?.models[0]).toBe(plainModel)
    expect(priced[1]?.models[1]?.price.input).toBe('$1.50')
  })
})
