import { describe, expect, it } from 'vitest'
import {
  getHostedResearchProviderId,
} from '~~/server/utils/research/hosted-provider'

describe('getHostedResearchProviderId', () => {
  it.each([null, 'provider'] as const)(
    'names the provider of a hosted job (engine %s)',
    (engine) => {
      expect(getHostedResearchProviderId({ engine, provider: 'google' }))
        .toBe('google')
    },
  )

  it('has no hosted provider for a custom job, also on Google', () => {
    expect(getHostedResearchProviderId({
      engine: 'custom',
      provider: 'google',
    })).toBeNull()
  })

  it('has no hosted provider for a provider without a research agent', () => {
    expect(getHostedResearchProviderId({
      engine: null,
      provider: 'deepseek',
    })).toBeNull()
  })
})
