import type { AdminChangeEntry } from '../../../app/utils/admin-list'
import { describe, expect, it } from 'vitest'
import {
  describeSiteOfferChange,
  describeSiteOfferState,
} from '../../../app/utils/admin-site-offers'

function toEntry(after: unknown): AdminChangeEntry {
  return { action: 'site-offer.set', flag: null, before: null, after }
}

describe('describeSiteOfferState', () => {
  const noDates = { startsOn: null, endsOn: null }

  it('names the last day of an open offer', () => {
    expect(describeSiteOfferState('open', noDates)).toBe('Free now.')
    expect(describeSiteOfferState('open', {
      startsOn: null, endsOn: '2027-01-31',
    })).toMatch(/^Free until .*31.*, that day too\.$/)
  })

  it('names both days of a scheduled offer', () => {
    expect(describeSiteOfferState('scheduled', {
      startsOn: '2027-01-10', endsOn: '2027-01-31',
    })).toMatch(/^Opens by itself\. Free from .*10.* until .*31.*\.$/)
  })

  it('says why an opened offer without a key is not free', () => {
    expect(describeSiteOfferState('no-key', noDates)).toContain('no key')
  })
})

describe('describeSiteOfferChange', () => {
  it('names the provider, the models and the dates', () => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'anthropic',
      change: 'opened',
      models: ['claude-haiku-5-5', 'some/model'],
      startsOn: null,
      endsOn: '2027-01-31',
    }))).toEqual({
      title: 'Anthropic: Offer opened',
      details: expect.stringMatching(/Haiku.*, some\/model\. until .*31/),
    })
  })

  it('counts the models of a long list', () => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'openrouter',
      change: 'created',
      models: ['a/1', 'a/2', 'a/3', 'a/4', 'a/5', 'a/6', 'a/7'],
    })).details).toBe('a/1, a/2, a/3, a/4, a/5 and 2 more')
  })

  it('shows an unknown entry as it is', () => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'anthropic', change: 'x',
    })).title).toBe('site-offer.set')
  })
})
