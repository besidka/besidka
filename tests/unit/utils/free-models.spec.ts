import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import {
  describeFreeBanner,
  describeFreePayer,
  describeFreeTime,
  describeFreeUse,
  listFreeModelsOfProvider,
  readFreeUse,
} from '~/utils/free-models'

const GATEWAY_KEY = toAllowedModelKey({
  gatewayId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5',
})
const LISTS = {
  freeModels: { chat: ['claude-haiku-5-5', GATEWAY_KEY] },
  usedUpFreeModels: { chat: ['claude-sonnet-5-6'] },
  freeModelEndDates: { chat: { 'claude-sonnet-5-6': '2027-01-31' } },
}

describe('free models of the page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2027-01-10T12:00:00Z') })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    [['A'], '2027-01-05', '2027-01-31', 'A is free here from Jan 5 to Jan 31, 2027'],
    [['A'], '2026-12-29', '2027-01-31', 'A is free here from Dec 29, 2026 to Jan 31, 2027'],
    [['A', 'B'], null, '2027-01-31', 'A and B are free here until Jan 31, 2027'],
    [['A'], '2027-01-05', '2027-01-05', 'A is free here on Jan 5, 2027'],
    [['A'], '2027-01-05', null, 'A is free here right now'],
    [['A', 'B', 'C'], null, null, 'A and 2 more models are free here right now'],
  ])('writes the banner of %j from %s to %s', (names, startsOn, endsOn, text) => {
    expect(describeFreeBanner({ names, startsOn, endsOn }))
      .toBe(`${text}. No key needed. Enjoy!`)
  })

  it('reads the exact model', () => {
    expect(readFreeUse(LISTS, { modelId: 'claude-haiku-5-5' }))
      .toEqual({ isUsedUp: false, endsOn: null })
    expect(readFreeUse(LISTS, { modelId: 'claude-sonnet-5-6' }))
      .toEqual({ isUsedUp: true, endsOn: '2027-01-31' })
    expect(readFreeUse(LISTS, { modelId: 'claude-opus-5-6' })).toBeNull()
    expect(readFreeUse(null, { modelId: 'claude-haiku-5-5' })).toBeNull()
  })

  it('lists the models of one provider or gateway', () => {
    expect(listFreeModelsOfProvider(LISTS, 'anthropic')).toEqual([
      expect.objectContaining({ key: 'claude-haiku-5-5', isUsedUp: false }),
      expect.objectContaining({ key: 'claude-sonnet-5-6', isUsedUp: true }),
    ])
    expect(listFreeModelsOfProvider(LISTS, 'openrouter')).toEqual([
      expect.objectContaining({ name: 'anthropic/claude-haiku-5.5' }),
    ])
    expect(listFreeModelsOfProvider(LISTS, 'openai')).toEqual([])
  })

  it.each([
    [false, null, 'Besidka pays for it', 'Besidka', 'No end date'],
    [
      false, '2027-01-31', 'Besidka pays for it until January 31, 2027',
      'Besidka, until January 31, 2027', 'Until January 31, 2027',
    ],
    [
      true, '2027-01-31', 'Used up for today. Free again at 00:00 UTC',
      'Besidka again from 00:00 UTC', 'Used up today',
    ],
    [
      true, '2027-01-10', 'Free use is over: today was the last day',
      'Your own key, free use is over', 'Over',
    ],
  ])('says who pays, used up %s, until %s', (
    isUsedUp, endsOn, tip, payer, time,
  ) => {
    const use = { isUsedUp, endsOn }

    expect(describeFreeUse(use)).toBe(tip)
    expect(describeFreePayer(use)).toBe(payer)
    expect(describeFreeTime(use)).toBe(time)
  })
})
