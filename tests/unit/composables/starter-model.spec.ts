import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type {
  AllowedModelInput,
  ModelLimits,
} from '../../../shared/utils/allowed-models'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { getModel } from '../../../shared/utils/model'
import { isAllowedModel } from '../../../shared/utils/allowed-models'
import { useStandInModel, useUserModel } from '../../../app/composables/model'
import {
  useStarterModel,
  useStarterModelReadiness,
} from '../../../app/composables/starter-model'
import { useFeatures } from '../../../app/composables/features'
import { isStarterSelection } from '../../../app/utils/starter-model'

const savedKeyProviderIds = ref<string[] | null>(null)
const modelLimits = shallowRef<ModelLimits | null>(null)

const keysError = shallowRef<Error | null>(null)

mockNuxtImport('useUserKeys', () => () => ({
  savedKeyProviderIds,
  error: keysError,
  hasModelKey: computed(() => savedKeyProviderIds.value?.length !== 0),
  hasKeyForProvider: (id: string) => savedKeyProviderIds.value?.includes(id),
  isPaidByOrganization: () => false,
}))
mockNuxtImport('useSpacePolicy', () => () => ({
  modelLimits,
  isModelAllowed: (model: AllowedModelInput) => {
    return isAllowedModel(modelLimits.value, model)
  },
}))

/** A page load in a space with these keys. */
async function openSpace(
  keys: string[],
  limits: Partial<ModelLimits> | null = null,
): Promise<string> {
  savedKeyProviderIds.value = null
  modelLimits.value = limits && {
    allowedModels: null,
    hiddenProviders: new Set(),
    highestPrice: null,
    offTools: new Set(),
    ...limits,
  }
  useStarterModel()
  savedKeyProviderIds.value = keys
  await nextTick()

  return useUserModel().userModel.value
}

describe('useStarterModel', () => {
  beforeEach(() => {
    localStorage.clear()
    useStandInModel().value = null
  })

  it('picks again for the space that is open (BES-795)', async () => {
    expect(await openSpace(['anthropic'])).toBe('claude-haiku-5-5')
    expect(isStarterSelection(localStorage.getItem('model')!)).toBe(true)
    expect(await openSpace(['deepseek'])).toBe('deepseek-flash')
    expect(await openSpace(['google'])).toBe('gemini-3.5-flash-lite')
    expect(localStorage.getItem('model')).toBeNull()
  })

  it('keeps the model that the person picked', async () => {
    await openSpace(['anthropic'])
    useUserModel().userModel.value = 'claude-haiku-5-5'

    expect(localStorage.getItem('model')).toBe('claude-haiku-5-5')
    expect(await openSpace(['deepseek'])).toBe('claude-haiku-5-5')
    expect(localStorage.getItem('model')).toBe('claude-haiku-5-5')
  })

  it('follows the default of the site, but not a choice', async () => {
    const { features } = useFeatures()

    expect(await openSpace(['anthropic'])).toBe('claude-haiku-5-5')

    features.value = {
      defaultModels: { chat: 'claude-sonnet-5-6' },
    } as ClientFeaturesPayload
    await nextTick()

    expect(useUserModel().userModel.value).toBe('claude-sonnet-5-6')
    expect(localStorage.getItem('model')).toBeNull()

    useUserModel().userModel.value = 'claude-haiku-5-5'
    features.value = {
      defaultModels: { chat: 'claude-opus-5-6' },
    } as ClientFeaturesPayload
    await nextTick()

    expect(await openSpace(['anthropic'])).toBe('claude-haiku-5-5')
    features.value = null
  })

  it('follows the free models of the site, but not a choice', async () => {
    const { features } = useFeatures()
    const { userModel } = useUserModel()

    function setFreeModels(chat: string[]) {
      features.value = {
        defaultModels: {}, freeModels: { chat },
      } as unknown as ClientFeaturesPayload

      return nextTick()
    }

    expect(await openSpace(['deepseek'])).toBe('deepseek-flash')

    await setFreeModels(['claude-haiku-5-5'])
    expect(userModel.value).toBe('claude-haiku-5-5')
    expect(isStarterSelection(localStorage.getItem('model')!)).toBe(true)

    await setFreeModels([])
    expect(userModel.value).toBe('deepseek-flash')

    await setFreeModels(['claude-haiku-5-5'])
    expect(await openSpace(['deepseek', 'anthropic'])).toBe('deepseek-flash')

    userModel.value = 'gemini-3.5-flash-lite'
    expect(await openSpace([])).toBe('gemini-3.5-flash-lite')
    features.value = null
  })

  it('stays on a used up free model only without any key', async () => {
    const { features } = useFeatures()

    features.value = {
      defaultModels: {},
      freeModels: {},
      usedUpFreeModels: { chat: ['claude-haiku-5-5'] },
    } as unknown as ClientFeaturesPayload

    expect(await openSpace([])).toBe('claude-haiku-5-5')
    expect(await openSpace(['deepseek'])).toBe('deepseek-flash')

    features.value = {
      ...features.value,
      freeModels: { chat: ['claude-sonnet-5-6'] },
    } as unknown as ClientFeaturesPayload

    expect(await openSpace([])).toBe('claude-sonnet-5-6')
    features.value = null
  })

  it('is ready once the keys and the features are known', async () => {
    const { features } = useFeatures()
    const { isReady, waitUntilReady } = useStarterModelReadiness()

    useState('starter-model:ready-space').value = null
    savedKeyProviderIds.value = null
    useStarterModel()
    await nextTick()
    expect(isReady.value).toBe(false)

    savedKeyProviderIds.value = []
    await nextTick()
    expect(isReady.value).toBe(false)

    features.value = { defaultModels: {} } as ClientFeaturesPayload
    await waitUntilReady()
    expect(isReady.value).toBe(true)

    useSpaceId().value = 'acme'
    expect(isReady.value).toBe(false)

    savedKeyProviderIds.value = null
    keysError.value = new Error('down')
    await nextTick()
    expect(isReady.value).toBe(true)

    keysError.value = null
    useSpaceId().value = null
    features.value = null
  })

  it('stands in for a choice that is not allowed here', async () => {
    localStorage.setItem('model', 'claude-opus-5-6')

    expect(await openSpace(['anthropic'], {
      allowedModels: new Set(['claude-sonnet-5-6']),
    })).toBe('claude-sonnet-5-6')
    expect(localStorage.getItem('model')).toBe('claude-opus-5-6')
    expect(await openSpace(['anthropic'])).toBe('claude-opus-5-6')
  })

  it('stands in with the default model when it works here', async () => {
    const { defaultModel } = useRuntimeConfig().public
    const { provider } = getModel(defaultModel as string)

    localStorage.setItem('model', 'claude-fable-5-2')

    expect(await openSpace([provider!.id], { highestPrice: '$$$' }))
      .toBe(defaultModel)
  })

  it('stays under the highest price and off a hidden provider', async () => {
    localStorage.setItem('model', 'claude-fable-5-2')

    expect(await openSpace(['anthropic'], { highestPrice: '$$$' }))
      .not.toBe('claude-fable-5-2')
    expect(await openSpace(['anthropic', 'deepseek'], {
      hiddenProviders: new Set(['anthropic']),
    })).toBe('deepseek-flash')
  })
})
