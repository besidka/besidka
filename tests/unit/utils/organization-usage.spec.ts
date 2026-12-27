import { describe, expect, it } from 'vitest'
import {
  addUsageMonths,
  formatUsageMonth,
  formatUsageResetDay,
  getUsageMonthRange,
  KEY_USAGE_FEATURE_LABELS,
  KEY_USAGE_FEATURES,
  KEY_USAGE_MONTH_PATTERN,
  listUsageMonths,
  toUsageDay,
  toUsageMonth,
} from '../../../shared/utils/key-usage'
import {
  formatLimitAmount,
  formatUsageCost,
} from '../../../shared/utils/organization-usage'
import {
  describeRequests,
  describeUsageGaps,
  getUsageModelName,
  getUsageProviderName,
  parseLimitAmount,
} from '../../../app/utils/organization-usage'

describe('months of the usage', () => {
  it('uses UTC, like the bills of the providers', () => {
    const date = new Date('2027-01-01T01:00:00+02:00')

    expect(toUsageDay(date)).toBe('2026-12-31')
    expect(toUsageMonth(date)).toBe('2026-12')
  })

  it('crosses the end of a year', () => {
    expect(addUsageMonths('2026-12', 1)).toBe('2027-01')
    expect(addUsageMonths('2027-01', -1)).toBe('2026-12')
    expect(getUsageMonthRange('2026-12'))
      .toEqual({ from: '2026-12-01', before: '2027-01-01' })
    expect(formatUsageResetDay(new Date('2026-12-31T23:59:59.000Z')))
      .toBe('January 1')
  })

  it('lists the current month and the twelve before it', () => {
    const months = listUsageMonths(new Date('2026-12-27T00:00:00.000Z'))

    expect(months).toHaveLength(13)
    expect(months[0]).toBe('2026-12')
    expect(months.at(-1)).toBe('2025-12')
    expect(months.every(month => KEY_USAGE_MONTH_PATTERN.test(month)))
      .toBe(true)
    expect(formatUsageMonth(months[0]!)).toBe('December 2026')
  })

  it('has a name for every feature', () => {
    expect(Object.keys(KEY_USAGE_FEATURE_LABELS)).toEqual(KEY_USAGE_FEATURES)
  })
})

describe('amounts', () => {
  it('never shows a small cost as nothing', () => {
    expect(formatUsageCost(0)).toBe('$0.00')
    expect(formatUsageCost(0.0004)).toBe('< $0.01')
    expect(formatUsageCost(1234.5)).toBe('$1,234.50')
  })

  it('shows a limit without empty cents', () => {
    expect(formatLimitAmount(20)).toBe('$20')
    expect(formatLimitAmount(12.5)).toBe('$12.50')
  })

  it.each([
    ['20', 20],
    [12.5, 12.5],
    ['0.01', 0.01],
    [100_000, 100_000],
  ])('takes %s', (value, amount) => {
    expect(parseLimitAmount(value)).toBe(amount)
  })

  it.each(['', '0', -1, '1.234', 100_001, 'ten', Number.NaN])(
    'refuses %s',
    (value) => {
      expect(parseLimitAmount(value)).toBeNull()
    },
  )
})

describe('words of the usage', () => {
  it('names what the app knows and keeps the rest', () => {
    expect(getUsageModelName('search')).toBe('Web search')
    expect(getUsageModelName('deepseek-flash')).not.toBe('deepseek-flash')
    expect(getUsageModelName('gpt-transcribe')).toBe('GPT Transcribe')
    expect(getUsageModelName('vendor/new')).toBe('vendor/new')
    expect(getUsageProviderName('deepseek')).toBe('DeepSeek')
    expect(getUsageProviderName('someone')).toBe('someone')
  })

  it('says what the cost leaves out', () => {
    expect(describeRequests(1)).toBe('1 request')
    expect(describeUsageGaps({ estimatedRequests: 0, unpricedRequests: 0 }))
      .toBeNull()
    expect(describeUsageGaps({ estimatedRequests: 1, unpricedRequests: 2 }))
      .toBe(
        'The cost of 1 request is an estimate. The price of 2 requests is '
        + 'unknown, so the cost leaves them out.',
      )
  })
})
