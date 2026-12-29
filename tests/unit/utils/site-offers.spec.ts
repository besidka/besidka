import type { GatewayModel } from '#shared/types/gateways.d'
import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import { describe, expect, it } from 'vitest'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import {
  getKeyGatewayId,
  getLowestOfferLimit,
  getSiteOfferState,
  isChatKeyProvider,
  listFreeEntries,
  listOfferableDirectModels,
  toFreeModelEndDates,
  toFreeModelOffTools,
  toFreeModels,
  toOfferableGatewayModel,
} from '#shared/utils/site-offers'

const TODAY = '2027-01-15'

function toEntry(entry: Partial<SiteOfferEntry> = {}): SiteOfferEntry {
  return {
    offerId: 1,
    provider: 'anthropic',
    service: 'chat',
    model: 'claude-haiku-5-5',
    startsOn: null,
    endsOn: null,
    ...entry,
  }
}

function toGatewayModel(model: Partial<GatewayModel>): GatewayModel {
  return {
    id: 'openai/gpt-5.4-mini',
    name: 'GPT-5.4 mini',
    pricing: { input: '0.00000075', output: '0.0000045' },
    modalities: { input: ['text', 'image'], output: ['text'] },
    hasAnswerLimit: true,
    ...model,
  } as GatewayModel
}

describe('listOfferableDirectModels', () => {
  it('lists chat models, also with a price that starts at a tier', () => {
    const models = listOfferableDirectModels('anthropic')

    expect(models.find(({ id }) => id === 'claude-haiku-5-5')).toEqual({
      id: 'claude-haiku-5-5',
      name: expect.any(String),
      inputPrice: 'from $0.10',
      outputPrice: 'from $0.50',
      priceTier: expect.any(String),
      messageHold: expect.closeTo(0.0155, 6),
      isAlwaysHighReasoning: false,
    })
    expect(models.map(({ id }) => id)).toContain('claude-sonnet-5-6')
  })

  it('leaves out research and image models', () => {
    const ids = [
      ...listOfferableDirectModels('google'),
      ...listOfferableDirectModels('openai'),
    ].map(({ id }) => id)

    expect(ids.length).toBeGreaterThan(5)
    expect(ids.filter(id => /research|image/.test(id))).toEqual([])
  })
})

describe('toOfferableGatewayModel', () => {
  it('shows the price of a million tokens', () => {
    expect(toOfferableGatewayModel(toGatewayModel({}))).toMatchObject({
      id: 'openai/gpt-5.4-mini', inputPrice: '$0.75', outputPrice: '$4.50',
    })
  })

  it.each<[string, Partial<GatewayModel>]>([
    ['without a price', { pricing: undefined }],
    ['without a price of the output', { pricing: { input: '0.1' } }],
    ['that makes images', { supportsImageGeneration: true }],
    ['that makes sound', {
      id: 'openai/gpt-audio',
      modalities: { input: ['text'], output: ['text', 'audio'] },
    }],
    ['that makes video', {
      id: 'google/gemini-omni',
      modalities: { input: ['text'], output: ['text', 'video'] },
    }],
    ['with an unknown output', { modalities: undefined }],
    ['with a charge for each request', {
      pricing: { input: '0', output: '0', request: '0.1' },
    }],
    ['that takes no limit on the answer', { hasAnswerLimit: false }],
    ['from a list without that limit', { hasAnswerLimit: undefined }],
    ['of several agents', { id: 'sakana/fugu-ultra' }],
    ['that searches by itself', { id: 'perplexity/sonar-pro' }],
    ['with a search in its id', { id: 'openai/gpt-5.4-mini:online' }],
  ])('refuses a model %s', (_name, model) => {
    expect(toOfferableGatewayModel(toGatewayModel(model))).toBeNull()
  })
})

describe('providers of offers', () => {
  it('tells a key of a gateway from a direct one and from a search', () => {
    expect(getKeyGatewayId('openrouter')).toBe('openrouter')
    expect(getKeyGatewayId('vercel-gateway')).toBe('vercel')
    expect(getKeyGatewayId('anthropic')).toBeNull()
    expect(isChatKeyProvider('anthropic')).toBe(true)
    expect(isChatKeyProvider('openrouter')).toBe(true)
    expect(isChatKeyProvider('exa')).toBe(false)
  })
})

describe('getSiteOfferState', () => {
  it.each<[
    string,
    [boolean, string | null, string | null, boolean],
  ]>([
    ['open', [true, null, null, true]],
    ['open', [true, TODAY, TODAY, true]],
    ['scheduled', [true, '2027-01-16', null, true]],
    ['ended', [true, null, '2027-01-14', true]],
    ['ended', [false, null, '2027-01-14', false]],
    ['stopped', [false, null, null, true]],
    ['no-key', [true, null, null, false]],
  ])('is %s for %j', (state, [isOpen, startsOn, endsOn, hasPayingKey]) => {
    expect(getSiteOfferState(
      { isOpen, startsOn, endsOn },
      hasPayingKey,
      TODAY,
    )).toBe(state)
  })
})

describe('listFreeEntries', () => {
  it('keeps the order and names a gateway model by its gateway', () => {
    expect(toFreeModels(listFreeEntries([
      toEntry({ model: 'claude-sonnet-5-6' }),
      toEntry(),
      toEntry({ provider: 'openrouter', model: 'anthropic/claude-haiku-5.5' }),
      toEntry(),
    ], TODAY))).toEqual({
      chat: [
        'claude-sonnet-5-6',
        'claude-haiku-5-5',
        toAllowedModelKey({
          gatewayId: 'openrouter', modelId: 'anthropic/claude-haiku-5.5',
        }),
      ],
    })
  })

  it.each<[string, Partial<SiteOfferEntry>]>([
    ['starts tomorrow', { startsOn: '2027-01-16' }],
    ['ended yesterday', { endsOn: '2027-01-14' }],
    ['is not in the catalog', { model: 'claude-1' }],
    ['belongs to another provider', { model: 'gpt-5.4-mini' }],
    ['searches the web by itself', {
      provider: 'openrouter', model: 'perplexity/sonar',
    }],
    ['is for a service that is not open yet', { service: 'read-aloud' }],
  ])('leaves out an entry that %s', (_name, entry) => {
    expect(listFreeEntries([toEntry(entry)], TODAY)).toEqual([])
  })

  it('takes the end date and the tools of the oldest offer', () => {
    const entries = listFreeEntries([
      toEntry({ endsOn: '2027-01-31' }),
      toEntry({ offerId: 2, endsOn: '2027-02-28', offTools: ['web-search'] }),
      toEntry({ offerId: 2, model: 'claude-sonnet-5-6' }),
    ], TODAY)

    expect(entries.map(({ offerId }) => offerId)).toEqual([1, 2])
    expect(toFreeModelEndDates(entries)).toEqual({
      chat: { 'claude-haiku-5-5': '2027-01-31' },
    })
    expect(toFreeModelOffTools(entries)).toEqual({})
  })
})

describe('a model whose highest price nobody knows', () => {
  it('is not offered', () => {
    const pricing = { input: '0.000001', output: '0.000002' }

    expect(toOfferableGatewayModel(toGatewayModel({ pricing }))).not.toBeNull()
    expect(toOfferableGatewayModel(toGatewayModel({
      pricing: { ...pricing, variesByProvider: true },
    }))).toBeNull()
    expect(toOfferableGatewayModel(toGatewayModel({
      id: 'xai/grok-4.20-multi-agent', pricing,
    }))).toBeNull()
    expect(listOfferableDirectModels('xai').map(({ id }) => id))
      .not.toContain('grok-4.20-multi-agent-0309')
  })
})

it('sets the lowest limit by the most expensive message', () => {
  expect(getLowestOfferLimit([])).toBe(0.01)
  expect(getLowestOfferLimit([{ messageHold: 0.001 }])).toBe(0.01)
  expect(getLowestOfferLimit([{ messageHold: 0.07 }])).toBe(0.07)
  expect(getLowestOfferLimit([{ messageHold: 0.013 }, { messageHold: 0.251 }]))
    .toBe(0.26)
})
