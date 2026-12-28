import type { Providers } from '#shared/types/providers.d'
import { describe, expect, it } from 'vitest'
import {
  isUsableDefaultModel,
  toUsableDefaultModels,
} from '#shared/utils/default-models'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'
import { VOICE_CHAT_PROVIDER_IDS } from '#shared/utils/voice-chat'
import { listTranscriptionModels } from '#shared/utils/voice-input'
import { providers } from '../../../providers'

function withRetirement(modelId: string, retiredAt: string): Providers {
  return providers.map(provider => ({
    ...provider,
    models: provider.models.map((model) => {
      return model.id === modelId ? { ...model, retiredAt } : model
    }),
  }))
}

describe('isUsableDefaultModel', () => {
  it('takes a text model for chat and background work only', () => {
    for (const task of ['chat', 'background'] as const) {
      expect(isUsableDefaultModel(providers, task, 'claude-haiku-5-5'))
        .toBe(true)
    }

    for (const task of ['dictation', 'voice-chat', 'read-aloud'] as const) {
      expect(isUsableDefaultModel(providers, task, 'claude-haiku-5-5'))
        .toBe(false)
    }
  })

  it('refuses image and deep research models', () => {
    const models = providers.flatMap(provider => provider.models)
    const special = models.filter((model) => {
      return model.imageGeneration || model.research
    })

    expect(special.length).toBeGreaterThan(0)

    for (const model of special) {
      expect(isUsableDefaultModel(providers, 'chat', model.id)).toBe(false)
    }
  })

  it('refuses every model of a gateway', () => {
    const gatewayEntry = listTranscriptionModels(providers)
      .find(entry => entry.gateway)!
    const gatewayVoice = VOICE_CHAT_MODELS.find(model => model.gateway)!
    const gatewayReader = READ_ALOUD_MODELS
      .find(model => model.route === 'openrouter')!

    expect(isUsableDefaultModel(providers, 'dictation', gatewayEntry.id))
      .toBe(false)
    expect(isUsableDefaultModel(providers, 'voice-chat', gatewayVoice.id))
      .toBe(false)
    expect(isUsableDefaultModel(providers, 'read-aloud', gatewayReader.id))
      .toBe(false)
  })
})

describe('toUsableDefaultModels', () => {
  it('drops a model on the day it retires', () => {
    const saved = { chat: 'claude-haiku-5-5', dictation: 'nope', other: 'x' }

    expect(toUsableDefaultModels(
      withRetirement('claude-haiku-5-5', '2999-01-01'),
      saved,
    )).toEqual({ chat: 'claude-haiku-5-5' })
    expect(toUsableDefaultModels(
      withRetirement('claude-haiku-5-5', '2020-01-01'),
      saved,
    )).toEqual({})
  })

  it('answers with nothing for a broken snapshot', () => {
    for (const value of [null, undefined, 'text', 5, [], { chat: 5 }]) {
      expect(toUsableDefaultModels(providers, value)).toEqual({})
    }
  })
})

it('has a built-in voice chat model for every direct provider', () => {
  for (const providerId of VOICE_CHAT_PROVIDER_IDS) {
    expect(VOICE_CHAT_MODELS.some((model) => {
      return model.default && !model.gateway && model.provider === providerId
    })).toBe(true)
  }
})
