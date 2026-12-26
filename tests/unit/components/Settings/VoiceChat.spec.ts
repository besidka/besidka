import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import type { VoiceChatSettings } from '#shared/types/voice-chat.d'
import {
  isChainedVoiceChatNext,
  mergeVoiceChatSettings,
  resolveVoiceChatModel,
  resolveVoiceChatSettings,
} from '#shared/utils/voice-chat'
import VoiceChat from '~/components/Settings/VoiceChat.vue'

enableAutoUnmount(afterEach)

const keyProviders = ref<string[]>(['openai'])
const areKeysLoading = ref<boolean>(false)
const settings = ref<VoiceChatSettings>(resolveVoiceChatSettings(null))
const language = ref<string | null>(null)
const isChainedOffered = ref<boolean>(false)
const hasDictationKey = ref<boolean>(false)
const setVoiceChat = vi.fn(async (patch) => {
  settings.value = mergeVoiceChatSettings(settings.value, patch)

  return true
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceChat: computed(() => settings.value),
    voiceInput: computed(() => ({ language: language.value })),
    setVoiceChat,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({
    savedKeyProviderIds: computed(() => {
      return areKeysLoading.value ? null : keyProviders.value
    }),
  })
})
mockNuxtImport('useVoiceCall', () => {
  return () => ({
    model: computed(() => {
      return resolveVoiceChatModel(settings.value.model, (provider) => {
        return keyProviders.value.includes(provider)
      })
    }),
    isChained: computed(() => {
      return isChainedOffered.value
        && isChainedVoiceChatNext(settings.value.model, (provider) => {
          return keyProviders.value.includes(provider)
        })
    }),
    chained: {
      isOffered: isChainedOffered,
      isPicked: computed(() => {
        return settings.value.model === 'dictation-read-aloud'
      }),
      hasVoiceKey: hasDictationKey,
      isDeviceVoice: ref<boolean>(true),
      modelsText: ref<string>('Dictation: A. Read aloud: B.'),
    },
  })
})

const played: string[] = []
const pause = vi.fn()

class FakeAudio extends EventTarget {
  constructor(private url: string) {
    super()
  }

  async play() {
    played.push(this.url)
  }

  pause = pause
}

function readVoice(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  return (wrapper.get('[data-testid="voice-chat-settings-voice"]')
    .element as HTMLSelectElement).value
}

describe('Settings VoiceChat', () => {
  beforeEach(() => {
    keyProviders.value = ['openai']
    areKeysLoading.value = false
    settings.value = resolveVoiceChatSettings(null)
    language.value = null
    isChainedOffered.value = false
    hasDictationKey.value = false
    played.length = 0
    setVoiceChat.mockClear()
    pause.mockClear()
    vi.stubGlobal('Audio', FakeAudio)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['menu', 'page'] as const)(
    'keeps the voice picked under each of female and male (%s)',
    async (variant) => {
      const wrapper = await mountSuspended(VoiceChat, { props: { variant } })

      expect(readVoice(wrapper)).toBe('gleam')

      await wrapper.get('[data-testid="voice-chat-settings-voice"]')
        .setValue('halo')
      await wrapper.get('[data-testid="voice-chat-settings-masculine"]')
        .trigger('change')
      await nextTick()

      expect(readVoice(wrapper)).toBe('meridian')

      await wrapper.get('[data-testid="voice-chat-settings-feminine"]')
        .trigger('change')
      await nextTick()

      expect(readVoice(wrapper)).toBe('halo')
      expect(setVoiceChat.mock.calls[0]).toEqual([
        { voices: { openai: { feminine: 'halo' } } },
      ])
    },
  )

  it('plays and stops the sample of the voice', async () => {
    language.value = 'uk'

    const wrapper = await mountSuspended(VoiceChat)
    const button = wrapper.get('[data-testid="voice-chat-settings-sample"]')

    expect(button.attributes('aria-label')).toBe('Listen to Gleam')
    await button.trigger('click')

    expect(played).toEqual(['/voice-chat/samples/gpt-live-1.2/gleam-uk.mp3'])
    expect(button.attributes('aria-label')).toBe('Stop the sample')

    await button.trigger('click')

    expect(pause).toHaveBeenCalled()
    expect(button.attributes('aria-label')).toBe('Listen to Gleam')
  })

  it('asks for a key when there is none', async () => {
    keyProviders.value = ['anthropic']

    const wrapper = await mountSuspended(VoiceChat)

    expect(wrapper.get('[data-testid="voice-chat-settings-voice"]')
      .attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="voice-chat-settings-add-key"]')
      .attributes('to')).toBe('/profile/keys?provider=openai')
    expect(wrapper.text()).toContain('Add a key from '
      + 'OpenAI, Google, xAI or Vercel AI Gateway on')
  })

  it('offers the models of the providers with a key', async () => {
    keyProviders.value = ['openai', 'google', 'xai', 'vercel-gateway']

    const wrapper = await mountSuspended(VoiceChat)
    const select = wrapper.get('[data-testid="voice-chat-settings-model"]')

    expect(select.findAll('option:disabled').map(option => option.text()))
      .toEqual([])
    await select.setValue('gemini-live-1')
    await nextTick()

    expect(setVoiceChat).toHaveBeenCalledWith({ model: 'gemini-live-1' })
    expect(readVoice(wrapper)).toBe('kore')
    expect(wrapper.text()).toContain('about $0.03 to $0.08 a minute')
    expect(wrapper.text()).toContain('Google may use your voice')
  })

  it('shows a voice without a known style by its name only', async () => {
    keyProviders.value = ['xai']
    settings.value = resolveVoiceChatSettings({ model: 'grok-voice-3.0' })

    const wrapper = await mountSuspended(VoiceChat)
    const names = wrapper.get('[data-testid="voice-chat-settings-voice"]')
      .findAll('option').map(option => option.text())

    expect(names).toContain('Eve')
    expect(names.join()).not.toContain('()')
  })

  it('names no missing key while the keys load', async () => {
    areKeysLoading.value = true

    const wrapper = await mountSuspended(VoiceChat)

    expect(wrapper.text()).toContain('(Google)')
    expect(wrapper.text()).not.toContain('needs a key')
  })

  it('asks to pick the gateway model when only its key is saved', async () => {
    keyProviders.value = ['vercel-gateway']

    const wrapper = await mountSuspended(VoiceChat)

    expect(wrapper.text())
      .toContain('Pick GPT-Live 1.2 (Vercel AI Gateway) above')
    expect(wrapper.text()).not.toContain('Add a key from')
  })

  it('names the key that the picked model needs', async () => {
    settings.value = resolveVoiceChatSettings({ model: 'gemini-live-1' })

    const wrapper = await mountSuspended(VoiceChat)
    const select = wrapper.get('[data-testid="voice-chat-settings-model"]')

    expect((select.element as HTMLSelectElement).value).toBe('gemini-live-1')
    expect(select.attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('Add a key from Google on')
    expect(wrapper.get('[data-testid="voice-chat-settings-add-key"]')
      .attributes('to')).toBe('/profile/keys?provider=google')
  })

  it.each(['menu', 'page'] as const)(
    'offers a voice chat on dictation and read aloud (%s)',
    async (variant) => {
      isChainedOffered.value = true
      hasDictationKey.value = true

      const wrapper = await mountSuspended(VoiceChat, { props: { variant } })

      await wrapper.get('[data-testid="voice-chat-settings-model"]')
        .setValue('dictation-read-aloud')
      await nextTick()

      expect(setVoiceChat)
        .toHaveBeenCalledWith({ model: 'dictation-read-aloud' })
      expect(wrapper.find('[data-testid="voice-chat-settings-voice"]')
        .exists()).toBe(false)
      expect(wrapper.text()).toContain('Dictation: A. Read aloud: B.')

      await wrapper.get('[data-testid="voice-chat-settings-model"]')
        .setValue('gpt-live-1.2')
      await nextTick()

      expect(readVoice(wrapper)).toBe('gleam')
    },
  )

  it('uses dictation and read aloud when no key has a voice model',
    async () => {
      isChainedOffered.value = true
      hasDictationKey.value = true
      keyProviders.value = ['deepseek']

      const wrapper = await mountSuspended(VoiceChat)
      const select = wrapper.get('[data-testid="voice-chat-settings-model"]')

      expect((select.element as HTMLSelectElement).value)
        .toBe('dictation-read-aloud')
      expect(wrapper.text()).not.toContain('Add a key from')
    })

  it('names the key that dictation and read aloud need', async () => {
    isChainedOffered.value = true
    keyProviders.value = ['anthropic']

    const wrapper = await mountSuspended(VoiceChat)

    expect(wrapper.text()).toContain('needs a key with a dictation model')
    expect(wrapper.text()).toContain('Add a key from')
  })
})
