import { afterEach, describe, expect, it, vi } from 'vitest'
import { getProviders } from '#shared/utils/providers'

function findModel(modelId: string) {
  return getProviders().providers
    .flatMap(provider => provider.models)
    .find(model => model.id === modelId)
}

describe('getProviders', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('serves the Gemini Flash price that applies on each day', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T23:59:00Z'))

    expect(findModel('gemini-3.8-flash')?.price.input).toBe('$0.75')

    vi.setSystemTime(new Date('2027-01-01T00:01:00Z'))

    expect(findModel('gemini-3.8-flash')?.price).toMatchObject({
      input: '$1.50',
      output: '$7.50',
      cacheRead: 0.15,
    })
    expect(findModel('gemini-3.6-flash')?.price.input).toBe('$1.50')
  })

  it('reuses the same catalog within one day', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-02-01T08:00:00Z'))

    const morning = getProviders().providers

    vi.setSystemTime(new Date('2027-02-01T20:00:00Z'))

    expect(getProviders().providers).toBe(morning)
  })
})
