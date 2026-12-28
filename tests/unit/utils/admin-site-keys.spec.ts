import type { AdminChangeEntry } from '../../../app/utils/admin-list'
import { describe, expect, it } from 'vitest'
import { describeSiteKeyChange } from '../../../app/utils/admin-site-keys'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { SITE_KEY_CHANGES, SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'

function toEntry(after: unknown): AdminChangeEntry {
  return { action: 'site-key.set', flag: null, before: null, after }
}

describe('describeSiteKeyChange', () => {
  it('names the provider and what happened', () => {
    expect(describeSiteKeyChange(toEntry({
      provider: 'vercel-gateway', change: 'replaced',
    }))).toEqual({ title: 'Vercel AI Gateway', details: 'Key replaced' })
  })

  it('knows every provider and every change', () => {
    for (const provider of SITE_KEY_PROVIDERS) {
      expect(resolveProviderMetaByKeyProviderId(provider), provider)
        .toBeDefined()
    }

    for (const change of SITE_KEY_CHANGES) {
      expect(describeSiteKeyChange(toEntry({ provider: 'exa', change })))
        .toEqual({ title: 'Exa', details: expect.stringMatching(/^(Key|Paid)/) })
    }
  })

  it('shows an unknown entry as it is', () => {
    expect(describeSiteKeyChange(toEntry({ provider: 'exa', change: 'x' })))
      .toEqual({
        title: 'site-key.set', details: '{"provider":"exa","change":"x"}',
      })
  })
})
