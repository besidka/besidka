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

const keyedIds = ref<string[]>([])

mockNuxtImport('useUserKeys', () => () => ({
  hasKeyForProvider: (id: string) => keyedIds.value.includes(id),
}))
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
    keyedIds.value = []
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

  it('has no mark for a model that another key pays for', () => {
    const { getFreeUse, shownFreeModels, isFreeChatModel } = useFreeAccess()

    expect(getFreeUse({ modelId: 'claude-haiku-5-5' }))
      .toEqual({ isUsedUp: false, endsOn: null })

    keyedIds.value = ['anthropic']

    expect(getFreeUse({ modelId: 'claude-haiku-5-5' })).toBeNull()
    expect(isFreeChatModel({ modelId: 'claude-haiku-5-5' })).toBe(true)
    expect(shownFreeModels.value.map(({ gatewayId }) => gatewayId))
      .toEqual(['openrouter'])
  })

  it('keeps a model with a used up limit apart from the free ones', () => {
    const access = useFreeAccess()

    expect(access.isFreeUseOver.value).toBe(false)

    useFeatures().features.value = {
      freeModels: {},
      usedUpFreeModels: { chat: ['claude-haiku-5-5'] },
      freeModelEndDates: { chat: { 'claude-haiku-5-5': '2027-01-31' } },
      spaces: [],
    } as unknown as ClientFeaturesPayload

    expect(access.freeChatModelKeys.value).toEqual([])
    expect(access.hasFreeChatModel.value).toBe(true)
    expect(access.isFreeUseOver.value).toBe(true)
    expect(access.getFreeUse({ modelId: 'claude-haiku-5-5' }))
      .toEqual({ isUsedUp: true, endsOn: '2027-01-31' })
  })
})
