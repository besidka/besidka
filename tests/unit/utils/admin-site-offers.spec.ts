import type { SiteOffer } from '#shared/types/site-offers.d'
import type { AdminChangeEntry } from '../../../app/utils/admin-list'
import { describe, expect, it } from 'vitest'
import {
  describeSiteOfferChange,
  describeSiteOfferState,
  listModelsFreeElsewhere,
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

describe('listModelsFreeElsewhere', () => {
  const offer: SiteOffer = {
    id: 1,
    provider: 'anthropic',
    isOpen: true,
    startsOn: null,
    endsOn: null,
    items: [{ service: 'chat', model: 'claude-haiku-5-5' }],
    tools: {},
    personDailyLimit: 0.05,
    networkDailyLimit: 0.5,
    siteDailyLimit: 2,
    totalLimit: 20,
    minimumAccountAgeDays: null,
    showsBanner: false,
  }

  it.each<[string, Partial<SiteOffer>, string[]]>([
    ['an open one', {}, ['claude-haiku-5-5']],
    ['a closed one', { isOpen: false }, []],
    ['one that has ended', { endsOn: '2020-01-01' }, []],
    ['one of another provider', { provider: 'openai' }, []],
    ['the offer itself', { id: 1 }, []],
  ])('looks at the other offers: %s', (_name, other, models) => {
    expect(listModelsFreeElsewhere(
      offer,
      [offer, { ...offer, id: 2, ...other }],
      ['anthropic', 'openai'],
    )).toEqual(models)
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
      details: expect.stringMatching(/Haiku.*, some\/model, until .*31/),
    })
  })

  it.each([
    [['connectors', 'skills', 'gone'], 'some/model, with connectors, skills'],
    [[], 'some/model, with no tools'],
    [undefined, 'some/model'],
  ])('names the tools %j', (tools, details) => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'openrouter', change: 'changed', models: ['some/model'], tools,
    })).details).toBe(details)
  })

  it('names the limits', () => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'openrouter',
      change: 'changed',
      models: ['some/model'],
      personDailyLimit: 0.05,
      siteDailyLimit: 2,
      totalLimit: 20,
    })).details).toBe(
      'some/model, up to $0.05 a day per person, $2.00 a day and $20.00 in '
      + 'total',
    )
  })

  it('names the limit of a network and the age of an account', () => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'openrouter',
      change: 'changed',
      models: ['some/model'],
      personDailyLimit: 0.05,
      networkDailyLimit: 0.5,
      siteDailyLimit: 2,
      totalLimit: 20,
      minimumAccountAgeDays: 7,
      showsBanner: true,
    })).details).toBe(
      'some/model, up to $0.05 a day per person, $0.50 a day per network, '
      + '$2.00 a day and $20.00 in total, for accounts from 7 days old, '
      + 'banner on',
    )
  })

  it.each([
    ['total-limit', 'the total was spent'],
    ['billing', 'a billing problem at the provider'],
  ])('says why Besidka stopped an offer: %s', (reason, text) => {
    expect(describeSiteOfferChange(toEntry({
      provider: 'anthropic', change: 'stopped', models: [], reason,
    })).title).toBe(`Anthropic: Stopped by itself: ${text}`)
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
