import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { GatewayModel } from '#shared/types/gateways.d'
import { useComposerDeepResearch } from '../../../app/composables/composer-deep-research'

type Selection
  = | { source: 'direct', modelId: string }
    | { source: 'gateway', gatewayId: string, modelId: string }

const state = vi.hoisted(() => ({ keys: [] as string[] }))
const isActive = shallowRef<boolean>(true)
const holdsGoogleData = shallowRef<boolean>(false)
const selection = shallowRef<Selection>({
  source: 'direct',
  modelId: 'deepseek-flash',
})
const gatewayModel = shallowRef<GatewayModel | null>(null)

mockNuxtImport('useFeature', () => () => {
  return computed(() => ({
    enabled: isActive.value,
    active: isActive.value,
    variant: null,
  }))
})
mockNuxtImport('useSelectedModelInfo', () => () => ({
  selection,
  gatewayModel,
}))
mockNuxtImport('useUserKeys', () => () => ({
  hasKeyForProvider: (providerId: string) => state.keys.includes(providerId),
}))
mockNuxtImport('useGoogleDataRecipientReason', () => () => ({
  holdsGoogleData,
}))

function createGatewayModel(
  toolCall: boolean,
  supportsReasoning?: boolean,
): GatewayModel {
  return {
    id: 'moonshotai/kimi-k2',
    name: 'Kimi K2',
    modalities: { input: ['text'], output: ['text'] },
    toolCall,
    supportsReasoning,
  } as unknown as GatewayModel
}

describe('useComposerDeepResearch', () => {
  beforeEach(() => {
    state.keys = ['exa']
    isActive.value = true
    holdsGoogleData.value = false
    selection.value = { source: 'direct', modelId: 'deepseek-flash' }
    gatewayModel.value = null
    useComposerDeepResearch().clear()
  })

  it('is offered for a chat model and stays off until asked for', () => {
    const deepResearch = useComposerDeepResearch()

    expect(deepResearch.isOffered.value).toBe(true)
    expect(deepResearch.isOn.value).toBe(false)

    deepResearch.set(true)

    expect(deepResearch.isOn.value).toBe(true)
    expect(deepResearch.modelRequest.value)
      .toEqual({ model: 'deepseek-flash' })
  })

  it('is not offered without the feature', () => {
    isActive.value = false

    expect(useComposerDeepResearch().isOffered.value).toBe(false)
  })

  it('leaves the hosted research models to their own flow', () => {
    selection.value = { source: 'direct', modelId: 'o4-mini-deep-research' }

    expect(useComposerDeepResearch().isOffered.value).toBe(false)
  })

  it('needs a search key for a model without its own search', () => {
    state.keys = []
    selection.value = { source: 'direct', modelId: 'qwen3.6-27b' }

    const deepResearch = useComposerDeepResearch()

    deepResearch.set(true)

    expect(deepResearch.hasSearch.value).toBe(false)
    expect(deepResearch.blockedReason.value)
      .toBe('This model needs an Exa or Brave Search key')
    expect(deepResearch.isOn.value).toBe(false)
  })

  it.each([
    ['claude-haiku-5-5', true],
    ['gpt-5.4-mini', true],
    ['deepseek-flash', false],
  ])('needs no search key for %s on its own key', (modelId, isHosted) => {
    state.keys = []
    selection.value = { source: 'direct', modelId }

    const deepResearch = useComposerDeepResearch()

    expect(deepResearch.hasNativeSearch.value).toBe(true)
    expect(deepResearch.isNativeSearchHosted.value).toBe(isHosted)
    expect(deepResearch.blockedReason.value).toBe('')
  })

  it('needs a search key for the same model through a gateway', () => {
    state.keys = []
    selection.value = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'anthropic/claude-haiku-5.5',
    }

    const deepResearch = useComposerDeepResearch()

    expect(deepResearch.hasNativeSearch.value).toBe(false)
    expect(deepResearch.blockedReason.value).not.toBe('')
  })

  it('never runs in a chat that holds Google data', () => {
    const deepResearch = useComposerDeepResearch()

    deepResearch.set(true)
    holdsGoogleData.value = true

    expect(deepResearch.blockedReason.value).toContain('Google data')
    expect(deepResearch.isOn.value).toBe(false)
  })

  it('works on a gateway model that calls tools', () => {
    selection.value = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'moonshotai/kimi-k2',
    }

    const deepResearch = useComposerDeepResearch()

    expect(deepResearch.isOffered.value).toBe(false)

    gatewayModel.value = createGatewayModel(false)

    expect(deepResearch.isOffered.value).toBe(false)

    gatewayModel.value = createGatewayModel(true)

    expect(deepResearch.isOffered.value).toBe(true)
    expect(deepResearch.modelRequest.value).toEqual({
      model: 'moonshotai/kimi-k2',
      gateway: 'openrouter',
    })
  })

  it('tells which level a run of a direct model uses', () => {
    const deepResearch = useComposerDeepResearch()

    selection.value = { source: 'direct', modelId: 'gpt-5.4-mini' }

    expect(deepResearch.resolveReasoning('high')).toBe('high')
    expect(deepResearch.resolveReasoning('off')).toBe('low')
    expect(deepResearch.resolveReasoning(undefined)).toBeNull()
    expect(deepResearch.isReasoningToggle.value).toBe(false)

    selection.value = { source: 'direct', modelId: 'qwen3.6-27b' }

    expect(deepResearch.isReasoningToggle.value).toBe(true)
  })

  it('tells which level a run through a gateway uses', () => {
    const deepResearch = useComposerDeepResearch()

    selection.value = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'moonshotai/kimi-k2',
    }
    gatewayModel.value = createGatewayModel(true, true)

    expect(deepResearch.resolveReasoning('high')).toBe('high')
    expect(deepResearch.isReasoningToggle.value).toBe(false)

    gatewayModel.value = createGatewayModel(true, false)

    expect(deepResearch.resolveReasoning('high')).toBeNull()
  })
})
