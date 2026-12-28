import { describe, expect, it } from 'vitest'
import {
  areModelsLimited,
  isAllowedModel,
  isKnownAllowedModelKey,
  readAllowedModelKey,
  toAllowedModelKey,
} from '../../../shared/utils/allowed-models'
import type { ModelLimits } from '../../../shared/utils/allowed-models'
import { isModelLegacy } from '../../../shared/utils/model-lifecycle'
import {
  getReplacementModelId,
} from '../../../shared/utils/replacement-model'
import { providers } from '../../../providers'

const gatewayModel = {
  gatewayId: 'openrouter', modelId: 'vendor/model',
} as const

function limit(limits: Partial<ModelLimits> = {}): ModelLimits {
  return {
    allowedModels: null,
    hiddenProviders: new Set(),
    highestPrice: null,
    ...limits,
  }
}

describe('allowed models', () => {
  it('keeps a model of a gateway apart from the direct one', () => {
    const key = toAllowedModelKey(gatewayModel)
    const limits = limit({ allowedModels: new Set([key]) })

    expect(readAllowedModelKey(key)).toEqual(gatewayModel)
    expect(isAllowedModel(limits, gatewayModel)).toBe(true)
    expect(isAllowedModel(limits, { modelId: 'vendor/model' })).toBe(false)
    expect(isAllowedModel(limits, { ...gatewayModel, gatewayId: 'vercel' }))
      .toBe(false)
    expect(isAllowedModel(null, gatewayModel)).toBe(true)
    expect(isAllowedModel(limit({ allowedModels: new Set() }), gatewayModel))
      .toBe(false)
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
      expect(isAllowedModel(limit({ allowedModels: new Set([key]) }), {
        modelId: model.id,
      })).toBe(true)
      expect(isKnownAllowedModelKey(model.id)).toBe(false)
    }
  })

  it('hides the models of a provider or a gateway', () => {
    const limits = limit({
      hiddenProviders: new Set(['anthropic', 'vercel-gateway']),
    })

    expect(isAllowedModel(limits, { modelId: 'claude-haiku-5-5' })).toBe(false)
    expect(isAllowedModel(limits, { modelId: 'deepseek-flash' })).toBe(true)
    expect(isAllowedModel(limits, gatewayModel)).toBe(true)
    expect(isAllowedModel(limits, { ...gatewayModel, gatewayId: 'vercel' }))
      .toBe(false)
    expect(isAllowedModel(limit({
      ...limits, allowedModels: new Set(['claude-haiku-5-5']),
    }), { modelId: 'claude-haiku-5-5' })).toBe(false)
  })

  it('hides every model above the highest price', () => {
    for (const highestPrice of ['$', '$$', '$$$'] as const) {
      for (const model of providers.flatMap(provider => provider.models)) {
        if (isModelLegacy(model) || !model.priceTier) {
          continue
        }

        expect(
          isAllowedModel(limit({ highestPrice }), { modelId: model.id }),
          `${model.id} under ${highestPrice}`,
        ).toBe(model.priceTier.length <= highestPrice.length)
      }
    }
  })

  it('refuses a gateway model whose price is not known', () => {
    const limits = limit({ highestPrice: '$$' })

    expect(isAllowedModel(limits, gatewayModel)).toBe(false)
    expect(isAllowedModel(limits, { ...gatewayModel, priceTier: null }))
      .toBe(false)
    expect(isAllowedModel(limits, { ...gatewayModel, priceTier: '$$' }))
      .toBe(true)
    expect(isAllowedModel(limits, { ...gatewayModel, priceTier: '$$$' }))
      .toBe(false)
  })

  it('knows whether anything is limited', () => {
    expect(areModelsLimited(limit())).toBe(false)
    expect(areModelsLimited(limit({ highestPrice: '$' }))).toBe(true)
    expect(areModelsLimited(limit({ allowedModels: new Set() }))).toBe(true)
    expect(areModelsLimited(limit({ hiddenProviders: new Set(['xai']) })))
      .toBe(true)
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
