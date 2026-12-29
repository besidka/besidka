import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { AllowedModelInput } from '../../../shared/utils/allowed-models'
import { toAllowedModelKey } from '../../../shared/utils/allowed-models'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useFeatures } from '../../../app/composables/features'
import { useFreeAccess } from '../../../app/composables/free-access'

const GATEWAY_MODEL_KEY = toAllowedModelKey({
  gatewayId: 'openrouter', modelId: 'openai/gpt-5',
})
const spaceId = ref<string | null>(null)
const forbidden = ref<string[]>([])

mockNuxtImport('useSpaceId', () => () => spaceId)
mockNuxtImport('useSpacePolicy', () => () => ({
  isModelAllowed: ({ modelId }: AllowedModelInput) => {
    return !forbidden.value.includes(modelId)
  },
}))

function setFeatures(allowsFreeModels: boolean) {
  useFeatures().features.value = {
    freeModels: { chat: ['claude-haiku-5-5', GATEWAY_MODEL_KEY] },
    spaces: [{ id: 'acme', allowsFreeModels }],
  } as unknown as ClientFeaturesPayload
}

describe('useFreeAccess', () => {
  beforeEach(() => {
    spaceId.value = null
    forbidden.value = []
    setFeatures(true)
  })

  afterEach(() => {
    useFeatures().features.value = null
  })

  it('tells a direct model from the same one of a gateway', () => {
    const { isFreeChatModel } = useFreeAccess()

    expect(isFreeChatModel({ modelId: 'claude-haiku-5-5' })).toBe(true)
    expect(isFreeChatModel({
      gatewayId: 'openrouter', modelId: 'openai/gpt-5',
    })).toBe(true)
    expect(isFreeChatModel({
      gatewayId: 'openrouter', modelId: 'claude-haiku-5-5',
    })).toBe(false)
    expect(isFreeChatModel({ modelId: 'openai/gpt-5' })).toBe(false)
  })

  it('counts in an organization only when it allows free access', () => {
    const { freeChatModelKeys, hasFreeChatModel } = useFreeAccess()

    spaceId.value = 'acme'
    expect(freeChatModelKeys.value).toHaveLength(2)
    expect(hasFreeChatModel.value).toBe(true)

    setFeatures(false)
    expect(freeChatModelKeys.value).toEqual([])
    expect(hasFreeChatModel.value).toBe(false)

    setFeatures(true)
    spaceId.value = 'unknown'
    expect(freeChatModelKeys.value).toEqual([])
  })

  it('has nothing to start with when the space allows none of them', () => {
    const { hasFreeChatModel } = useFreeAccess()

    forbidden.value = ['claude-haiku-5-5', 'openai/gpt-5']

    expect(hasFreeChatModel.value).toBe(false)
  })
})
