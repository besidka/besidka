import { describe, expect, it } from 'vitest'
import {
  isAllowedModel,
  isKnownAllowedModelKey,
  readAllowedModelKey,
  toAllowedModelKey,
} from '../../../shared/utils/allowed-models'
import { isModelLegacy } from '../../../shared/utils/model-lifecycle'
import {
  getReplacementModelId,
} from '../../../shared/utils/replacement-model'
import { providers } from '../../../providers'

const gatewayModel = {
  gatewayId: 'openrouter', modelId: 'vendor/model',
} as const

describe('allowed models', () => {
  it('keeps a model of a gateway apart from the direct one', () => {
    const key = toAllowedModelKey(gatewayModel)

    expect(readAllowedModelKey(key)).toEqual(gatewayModel)
    expect(isAllowedModel(new Set([key]), gatewayModel)).toBe(true)
    expect(isAllowedModel(new Set([key]), { modelId: 'vendor/model' }))
      .toBe(false)
    expect(isAllowedModel(new Set([key]), {
      ...gatewayModel, gatewayId: 'vercel',
    })).toBe(false)
    expect(isAllowedModel(null, gatewayModel)).toBe(true)
    expect(isAllowedModel(new Set(), gatewayModel)).toBe(false)
  })

  it('can save every current model of the catalog', () => {
    const models = providers.flatMap(provider => provider.models)

    for (const model of models.filter(item => !isModelLegacy(item))) {
      expect(isKnownAllowedModelKey(model.id), model.id).toBe(true)
    }
  })

  it('counts a retired model as the one after it', () => {
    const retired = providers
      .flatMap(provider => provider.models)
      .filter(model => isModelLegacy(model) && getReplacementModelId(model))

    expect(retired).not.toEqual([])

    for (const model of retired) {
      const key = toAllowedModelKey({ modelId: model.id })

      expect(key).not.toBe(model.id)
      expect(isAllowedModel(new Set([key]), { modelId: model.id })).toBe(true)
      expect(isKnownAllowedModelKey(model.id)).toBe(false)
    }
  })

  it.each([
    'no-such-model',
    '',
    '{"source":"gateway"}',
    '{"modelId":"a","gatewayId":"openrouter","source":"gateway"}',
  ])('refuses the key %j', (key) => {
    expect(isKnownAllowedModelKey(key)).toBe(false)
  })
})
