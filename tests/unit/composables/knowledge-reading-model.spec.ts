import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useKnowledgeReadingModel } from '../../../app/composables/knowledge-reading-model'

const mocks = vi.hoisted(() => ({
  selection: { value: null as unknown },
  gatewayModel: { value: null as unknown },
}))

mockNuxtImport('useSelectedModelInfo', () => () => ({
  selection: computed(() => mocks.selection.value),
  gatewayModel: computed(() => mocks.gatewayModel.value),
  name: computed(() => 'Picked Model'),
}))
mockNuxtImport('getModel', () => (modelId: string) => {
  return modelId === 'unknown'
    ? { model: null, provider: null }
    : {
      model: {
        price: { tokens: 1_000_000, input: '$1.00', output: '$5.00' },
        modalities: {
          input: modelId === 'vision' ? ['text', 'image'] : ['text'],
        },
      },
      provider: { id: 'anthropic', name: 'Anthropic' },
    }
})

function selectGateway(gatewayModel: unknown) {
  mocks.selection.value = {
    source: 'gateway',
    gatewayId: 'openrouter',
    modelId: 'vendor/model',
  }
  mocks.gatewayModel.value = gatewayModel
}

describe('useKnowledgeReadingModel', () => {
  beforeEach(() => {
    mocks.selection.value = { source: 'provider', modelId: 'vision' }
    mocks.gatewayModel.value = null
  })

  it('describes a direct model', () => {
    expect(useKnowledgeReadingModel().value).toEqual({
      modelId: 'vision',
      gatewayId: null,
      name: 'Picked Model',
      recipientName: 'Anthropic',
      seesImages: true,
      inputPrice: 1,
      outputPrice: 5,
    })
  })

  it('knows a direct model that does not see images', () => {
    mocks.selection.value = { source: 'provider', modelId: 'text' }

    expect(useKnowledgeReadingModel().value.seesImages).toBe(false)
  })

  it('has no price for a model it does not know', () => {
    mocks.selection.value = { source: 'provider', modelId: 'unknown' }

    expect(useKnowledgeReadingModel().value).toMatchObject({
      seesImages: false,
      inputPrice: null,
      outputPrice: null,
    })
  })

  it('describes a gateway model with the prices of its catalog', () => {
    selectGateway({
      modalities: { input: ['text', 'image'], output: ['text'] },
      pricing: { input: '0.000002', output: '0.00001' },
    })

    const model = useKnowledgeReadingModel().value

    expect(model).toMatchObject({
      modelId: 'vendor/model',
      gatewayId: 'openrouter',
      recipientName: 'OpenRouter',
      seesImages: true,
    })
    expect(model.inputPrice).toBeCloseTo(2)
    expect(model.outputPrice).toBeCloseTo(10)
  })

  it.each([
    ['only when the catalog says it takes no images', {
      modalities: { input: ['text'], output: ['text'] },
    }, false],
    ['not when the catalog says nothing', {}, true],
    ['not while the catalog is loading', null, true],
  ])('refuses a gateway model %s', (_label, gatewayModel, expected) => {
    selectGateway(gatewayModel)

    expect(useKnowledgeReadingModel().value.seesImages).toBe(expected)
  })
})
