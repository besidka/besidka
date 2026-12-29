import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultModel } from '../../../providers'
import { useUserModel } from '../../../app/composables/model'
import { getModel } from '../../../shared/utils/model'
import {
  getSelectionGatewayId,
  parseModelSelection,
  serializeModelSelection,
} from '../../../shared/utils/model-selection'

const openRouterModelId = 'anthropic/claude-opus-5:free'

describe('parseModelSelection', () => {
  it('returns the bare model id as-is', () => {
    expect(parseModelSelection('gemini-3.5-flash', 'fallback-model'))
      .toEqual({ source: 'provider', modelId: 'gemini-3.5-flash' })
  })

  it('falls back to the default model when nothing is stored', () => {
    expect(parseModelSelection(null, 'fallback-model'))
      .toEqual({ source: 'provider', modelId: 'fallback-model' })
    expect(parseModelSelection('', 'fallback-model'))
      .toEqual({ source: 'provider', modelId: 'fallback-model' })
  })

  it('falls back to the raw legacy value for a JSON-shaped string that '
    + 'is not valid JSON, instead of throwing', () => {
    expect(parseModelSelection('{not json at all', 'fallback-model'))
      .toEqual({ source: 'provider', modelId: '{not json at all' })
  })

  it('round-trips a gateway JSON selection instead of degrading to the '
    + 'fallback model id', () => {
    const raw = JSON.stringify({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    })

    expect(parseModelSelection(raw, 'fallback-model')).toEqual({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    })
  })

  it('falls back to the default model for a structurally invalid gateway '
    + 'selection', () => {
    const raw = JSON.stringify({
      source: 'gateway',
      gatewayId: 'not-a-real-gateway',
      modelId: 'openai/gpt-5',
    })

    expect(parseModelSelection(raw, 'fallback-model'))
      .toEqual({ source: 'provider', modelId: raw })
  })
})

describe('serializeModelSelection', () => {
  it('writes a provider selection as the bare model id', () => {
    expect(serializeModelSelection({
      source: 'provider',
      modelId: 'gemini-3.5-flash',
    })).toBe('gemini-3.5-flash')
  })

  it('round-trips a gateway selection through JSON', () => {
    const selection = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: openRouterModelId,
    } as const
    const raw = serializeModelSelection(selection)

    expect(raw.startsWith('{')).toBe(true)
    expect(parseModelSelection(raw, 'fallback-model')).toEqual(selection)
  })
})

describe('getSelectionGatewayId', () => {
  it('returns undefined for a provider selection', () => {
    expect(getSelectionGatewayId({
      source: 'provider',
      modelId: 'gemini-3.5-flash',
    })).toBeUndefined()
  })

  it('returns the gateway id for a gateway selection', () => {
    expect(getSelectionGatewayId({
      source: 'gateway',
      gatewayId: 'vercel',
      modelId: 'openai/gpt-4o',
    })).toBe('vercel')
  })
})

describe('useUserModel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('loads a stored model id as-is', () => {
    localStorage.setItem('model', 'gpt-5.4')

    const { userModel } = useUserModel()

    expect(userModel.value).toBe('gpt-5.4')
  })

  it('falls back to the build-time default model', () => {
    const { userModel } = useUserModel()

    expect(userModel.value).toBe(defaultModel)
  })

  it('writes a plain model id to local storage', () => {
    const { userModel } = useUserModel()

    userModel.value = 'gpt-5.4'

    expect(localStorage.getItem('model')).toBe('gpt-5.4')
  })

  it('survives a corrupt stored value', () => {
    localStorage.setItem('model', '{"source":"gateway"')

    const { userModel } = useUserModel()

    expect(userModel.value).toBe(defaultModel)
  })

  it('falls back to the default model when a stored model id no '
    + 'longer exists in the curated catalog', () => {
    localStorage.setItem('model', 'kimi-k2.5')

    const { userModel } = useUserModel()

    expect(userModel.value).toBe(defaultModel)
  })

  it.each([
    ['kimi-k2.6', 'kimi-k3.2-flash'],
    ['gpt-4.1-nano', 'gpt-5.6-luna'],
    ['o4-mini-deep-research', 'gpt-5.6-luna'],
  ])('moves a stored deprecated model without a replacement to the starter '
    + 'model of its provider: %s', (modelId, starterModelId) => {
    const { model } = getModel(modelId)

    expect(model?.status).toBe('deprecated')
    expect(model?.replacedBy).toBeUndefined()

    localStorage.setItem('model', modelId)

    const { userModel } = useUserModel()

    expect(userModel.value).toBe(starterModelId)
  })

  it.each([
    ['gemini-4-argon', 'gemini-4-carbon'],
    ['gemini-2.5-pro', 'gemini-3.8-flash'],
    ['gemini-2.5-flash', 'gemini-3.5-flash-lite'],
  ])('moves a stored deprecated model to the model that replaced it: %s', (
    modelId,
    replacementId,
  ) => {
    expect(getModel(modelId).model?.replacedBy).toBe(replacementId)

    localStorage.setItem('model', modelId)

    const { userModel } = useUserModel()

    expect(userModel.value).toBe(replacementId)
  })

  it('moves a stored GPT Image 2 to its successor on its shutdown day', () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    try {
      localStorage.setItem('model', 'gpt-image-2')
      vi.setSystemTime(new Date('2027-02-09T23:59:00Z'))

      expect(useUserModel().userModel.value).toBe('gpt-image-2')

      vi.setSystemTime(new Date('2027-02-10T00:01:00Z'))

      expect(useUserModel().userModel.value).toBe('gpt-image-2.6-flare')
    } finally {
      vi.useRealTimers()
    }
  })

  it('moves a stored GPT Image 2 to its successor on its shutdown day', () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    try {
      localStorage.setItem('model', 'gpt-image-2')
      vi.setSystemTime(new Date('2027-02-09T23:59:00Z'))

      expect(useUserModel().userModel.value).toBe('gpt-image-2')

      vi.setSystemTime(new Date('2027-02-10T00:01:00Z'))

      expect(useUserModel().userModel.value).toBe('gpt-image-2.6-flare')
    } finally {
      vi.useRealTimers()
    }
  })

  it('round-trips a stored gateway selection through `selection` instead '
    + 'of degrading to the fallback model id', () => {
    localStorage.setItem('model', JSON.stringify({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    }))

    const { selection, userModel } = useUserModel()

    expect(selection.value).toEqual({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    })
    expect(userModel.value).toBe('openai/gpt-5')
  })

  it('keeps writing provider selections as a bare string', () => {
    const { selection } = useUserModel()

    selection.value = { source: 'provider', modelId: 'gpt-5.4' }

    expect(localStorage.getItem('model')).toBe('gpt-5.4')
  })

  it('stores a gateway selection as JSON and reads it back', () => {
    const { selection, userModel } = useUserModel()

    selection.value = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    }

    expect(JSON.parse(localStorage.getItem('model') as string)).toEqual({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    })
    expect(selection.value).toEqual({
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'openai/gpt-5',
    })
    expect(userModel.value).toBe('openai/gpt-5')
  })

  it('writes a provider selection when the legacy string ref is set', () => {
    const { selection, userModel } = useUserModel()

    selection.value = {
      source: 'gateway',
      gatewayId: 'vercel',
      modelId: 'openai/gpt-4o',
    }
    userModel.value = 'gpt-5.4'

    expect(localStorage.getItem('model')).toBe('gpt-5.4')
    expect(selection.value).toEqual({
      source: 'provider',
      modelId: 'gpt-5.4',
    })
  })
})
