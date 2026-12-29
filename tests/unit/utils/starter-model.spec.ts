import { describe, expect, it } from 'vitest'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { getModel } from '#shared/utils/model'
import { parseModelSelection } from '#shared/utils/model-selection'
import {
  STARTER_MODELS,
  isStarterSelection,
  pickStarterModelId,
  serializeStarterSelection,
} from '../../../app/utils/starter-model'

const DEFAULT_MODEL_ID = 'gemini-3.5-flash-lite'

describe('pickStarterModelId', () => {
  it('lists only models that exist and are not deprecated', () => {
    for (const starter of STARTER_MODELS) {
      const { model, provider } = getModel(starter.modelId)

      expect(model, starter.modelId).not.toBeNull()
      expect(model?.status).not.toBe('deprecated')
      expect(provider?.id).toBe(starter.providerId)
    }
  })

  it('keeps the default when its provider has a key', () => {
    expect(pickStarterModelId(DEFAULT_MODEL_ID, ['google', 'anthropic']))
      .toBeNull()
  })

  it('puts the default in the code before the starters (BES-797)', () => {
    const pick = (keys: string[]) => {
      return pickStarterModelId(
        'claude-opus-5-6',
        keys,
        [],
        null,
        DEFAULT_MODEL_ID,
      )
    }

    expect(pick(['google', 'anthropic'])).toBeNull()
    expect(pick(['google', 'deepseek'])).toBe(DEFAULT_MODEL_ID)
    expect(pick(['deepseek'])).toBe('deepseek-flash')
    expect(pick([])).toBeNull()
  })

  it('picks a model for the provider the user has a key for', () => {
    expect(pickStarterModelId(DEFAULT_MODEL_ID, ['anthropic']))
      .toBe('claude-haiku-5-5')
    expect(pickStarterModelId(DEFAULT_MODEL_ID, ['openai', 'deepseek']))
      .toBe('deepseek-flash')
  })

  it('keeps the default when only gateways or search keys are saved', () => {
    expect(pickStarterModelId(DEFAULT_MODEL_ID, ['vercel-gateway', 'brave']))
      .toBeNull()
    expect(pickStarterModelId(DEFAULT_MODEL_ID, [])).toBeNull()
  })

  it('starts on a key of the organization before a key of the person', () => {
    const saved = ['deepseek', 'anthropic', 'exa']

    expect(pickStarterModelId(DEFAULT_MODEL_ID, saved, ['anthropic', 'exa']))
      .toBe('claude-haiku-5-5')
    expect(pickStarterModelId(DEFAULT_MODEL_ID, saved, ['exa']))
      .toBe('deepseek-flash')
    expect(pickStarterModelId(
      DEFAULT_MODEL_ID,
      ['google', 'anthropic'],
      ['anthropic'],
    )).toBe('claude-haiku-5-5')
  })
  it('starts on a model that the organization allows', () => {
    const saved = ['google', 'anthropic']
    const allow = (allowedModels: string[]) => ({
      allowedModels: new Set(allowedModels),
      hiddenProviders: new Set<string>(),
      highestPrice: null,
      offTools: new Set(),
    })

    expect(pickStarterModelId(
      DEFAULT_MODEL_ID,
      saved,
      saved,
      allow(['claude-opus-5-6', 'gpt-5.4-mini']),
    )).toBe('claude-opus-5-6')
    expect(pickStarterModelId(
      DEFAULT_MODEL_ID,
      saved,
      saved,
      allow(['claude-opus-5-6', 'claude-haiku-5-5']),
    )).toBe('claude-haiku-5-5')
  })
})

describe('pickStarterModelId with free models (BES-801)', () => {
  const free = ['claude-haiku-5-5', 'claude-sonnet-5-6', 'gpt-5.4-mini']

  function pick(
    savedKeys: string[],
    options: {
      defaultModelId?: string
      freeModelKeys?: string[]
      allowedModels?: string[]
    } = {},
  ) {
    return pickStarterModelId(
      options.defaultModelId ?? DEFAULT_MODEL_ID,
      savedKeys,
      [],
      options.allowedModels
        ? {
          allowedModels: new Set(options.allowedModels),
          hiddenProviders: new Set<string>(),
          highestPrice: null,
          offTools: new Set(),
        }
        : null,
      DEFAULT_MODEL_ID,
      options.freeModelKeys ?? free,
    )
  }

  it('starts a person without any key on the first free model', () => {
    expect(pick([])).toBe('claude-haiku-5-5')
    expect(pick([], { freeModelKeys: free.toReversed() }))
      .toBe('gpt-5.4-mini')
  })

  it('does so also with a key of another provider', () => {
    expect(pick(['google'])).toBe('claude-haiku-5-5')
    expect(pick(['deepseek', 'exa'])).toBe('claude-haiku-5-5')
  })

  it('keeps the default of the site when it is free', () => {
    expect(pick([], { defaultModelId: 'claude-sonnet-5-6' })).toBeNull()
  })

  it('skips the models of a provider that has a key here', () => {
    expect(pick(['anthropic'])).toBe('gpt-5.4-mini')
    expect(pick(['anthropic', 'openai'])).toBe('claude-haiku-5-5')
    expect(pick(['anthropic', 'google'], {
      freeModelKeys: ['claude-sonnet-5-6'],
    })).toBeNull()
  })

  it('never starts on a free model of a gateway', () => {
    const key = toAllowedModelKey({
      gatewayId: 'openrouter', modelId: 'claude-haiku-5-5',
    })

    expect(pick([], { freeModelKeys: [key] })).toBeNull()
  })

  it('leaves out what the organization does not allow', () => {
    expect(pick([], { allowedModels: ['gpt-5.4-mini'] }))
      .toBe('gpt-5.4-mini')
    expect(pick([], { allowedModels: ['grok-4.6'] })).toBeNull()
  })
})

describe('starter selection', () => {
  it('is read as a normal choice and can be told from one', () => {
    const selection = {
      source: 'provider', modelId: 'claude-haiku-5-5',
    } as const
    const stored = serializeStarterSelection(selection)

    expect(isStarterSelection(stored)).toBe(true)
    expect(parseModelSelection(stored, DEFAULT_MODEL_ID)).toEqual(selection)
  })

  it.each([
    'claude-haiku-5-5',
    '{"source":"gateway","gatewayId":"openrouter","modelId":"a/b"}',
    '{"broken',
    'null',
    '',
  ])('never takes %j for a starter', (stored) => {
    expect(isStarterSelection(stored)).toBe(false)
  })
})
