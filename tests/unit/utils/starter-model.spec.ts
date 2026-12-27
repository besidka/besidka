import { describe, expect, it } from 'vitest'
import { getModel } from '#shared/utils/model'
import {
  STARTER_MODELS,
  pickStarterModelId,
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
})
