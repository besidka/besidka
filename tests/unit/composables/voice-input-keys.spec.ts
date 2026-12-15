import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { useVoiceInputKeys } from '~/composables/voice-input-keys'

enableAutoUnmount(afterEach)

const keyProviders = ref<string[] | null>(null)
const savedModel = ref<string | null>(null)

mockNuxtImport('useUserKeys', () => {
  return () => ({
    hasKeyForProvider: (providerId: string) => {
      return keyProviders.value?.includes(providerId) ?? true
    },
    savedKeyProviderIds: computed(() => keyProviders.value),
  })
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceInput: computed(() => ({ model: savedModel.value })),
  })
})

async function mountKeys() {
  let keys: ReturnType<typeof useVoiceInputKeys> | undefined

  await mountSuspended(defineComponent({
    setup() {
      keys = useVoiceInputKeys()

      return () => h('div')
    },
  }))

  return keys!
}

describe('useVoiceInputKeys', () => {
  beforeEach(() => {
    keyProviders.value = null
    savedModel.value = null
  })

  it('counts no provider until the keys load', async () => {
    const keys = await mountKeys()

    expect(keys.isKeysLoaded.value).toBe(false)
    expect(keys.hasVoiceKey.value).toBe(false)
    expect(keys.isRouteKeyed('openai')).toBe(false)
  })

  it('ignores keys that cannot transcribe', async () => {
    keyProviders.value = ['anthropic']

    const keys = await mountKeys()

    expect(keys.isKeysLoaded.value).toBe(true)
    expect(keys.hasVoiceKey.value).toBe(false)
    expect(keys.selectedModelId.value).toBeNull()
  })

  it('picks the only keyed model when nothing is saved', async () => {
    keyProviders.value = ['google']

    const keys = await mountKeys()

    expect(keys.selectedModelId.value).toBe('gemini-transcribe-1')
  })

  it('never swaps a saved model without a key for another', async () => {
    keyProviders.value = ['google']
    savedModel.value = 'gpt-transcribe'

    const keys = await mountKeys()

    expect(keys.selectedModelId.value).toBeNull()
  })

  it('asks for a choice with both keys until a model is saved', async () => {
    keyProviders.value = ['openai', 'google']

    const keys = await mountKeys()

    expect(keys.selectedModelId.value).toBeNull()

    savedModel.value = 'gemini-transcribe-1'

    expect(keys.selectedModelId.value).toBe('gemini-transcribe-1')
  })

  it('never picks a gateway model the user did not save', async () => {
    keyProviders.value = ['openrouter']

    const keys = await mountKeys()

    expect(keys.hasVoiceKey.value).toBe(true)
    expect(keys.hasDirectVoiceKey.value).toBe(false)
    expect(keys.selectedModelId.value).toBeNull()
  })

  it('uses a saved gateway model when its key exists', async () => {
    keyProviders.value = ['openai', 'openrouter']
    savedModel.value = 'openrouter:openai/whisper-large-v3-turbo'

    const keys = await mountKeys()

    expect(keys.isRouteKeyed('openrouter')).toBe(true)
    expect(keys.selectedModelId.value)
      .toBe('openrouter:openai/whisper-large-v3-turbo')
  })

  it('picks xAI when it is the only direct key', async () => {
    keyProviders.value = ['xai']

    const keys = await mountKeys()

    expect(keys.selectedModelId.value).toBe('grok-voice-transcribe-2.0')
  })
})
