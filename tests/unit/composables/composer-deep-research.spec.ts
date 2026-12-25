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

function createGatewayModel(toolCall: boolean): GatewayModel {
  return {
    id: 'moonshotai/kimi-k2',
    name: 'Kimi K2',
    modalities: { input: ['text'], output: ['text'] },
    toolCall,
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

  it('needs a key of a search provider', () => {
    state.keys = []

    const deepResearch = useComposerDeepResearch()

    deepResearch.set(true)

    expect(deepResearch.hasSearch.value).toBe(false)
    expect(deepResearch.blockedReason.value)
      .toBe('Needs an Exa or Brave Search key, or Claude on an Anthropic key')
    expect(deepResearch.isOn.value).toBe(false)
  })

  it('needs no search key for a Claude model on its own key', () => {
    state.keys = []
    selection.value = { source: 'direct', modelId: 'claude-haiku-5-5' }

    const deepResearch = useComposerDeepResearch()

    expect(deepResearch.hasNativeSearch.value).toBe(true)
    expect(deepResearch.blockedReason.value).toBe('')

    selection.value = {
      source: 'gateway',
      gatewayId: 'openrouter',
      modelId: 'anthropic/claude-haiku-5.5',
    }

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
})
