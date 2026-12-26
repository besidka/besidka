import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import type { ReadAloudSettings } from '#shared/types/read-aloud.d'
import {
  mergeReadAloudSettings,
  resolveReadAloudModel,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import ReadAloud from '~/components/Settings/ReadAloud.vue'

enableAutoUnmount(afterEach)

const keyProviders = ref<string[]>([])
const settings = ref<ReadAloudSettings>(resolveReadAloudSettings(null))
const setReadAloud = vi.fn(async (patch) => {
  settings.value = mergeReadAloudSettings(settings.value, patch)

  return true
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    readAloud: computed(() => settings.value),
    voiceInput: computed(() => ({ language: 'en' })),
    setReadAloud,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({ savedKeyProviderIds: computed(() => keyProviders.value) })
})
mockNuxtImport('useReadAloud', () => {
  return () => ({
    model: computed(() => {
      return resolveReadAloudModel(settings.value.model, (provider) => {
        return keyProviders.value.includes(provider)
      })
    }),
  })
})

const played: string[] = []

class FakeAudio extends EventTarget {
  pause = vi.fn()

  constructor(private url: string) {
    super()
  }

  async play() {
    played.push(this.url)
  }
}

function testId(name: string) {
  return `[data-testid="read-aloud-settings-${name}"]`
}

describe('Settings ReadAloud', () => {
  beforeEach(() => {
    keyProviders.value = []
    settings.value = resolveReadAloudSettings(null)
    setReadAloud.mockClear()
    played.length = 0
    vi.stubGlobal('Audio', FakeAudio)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['menu', 'page'] as const)(
    'reads with the device when no key can read (%s)',
    async (variant) => {
      keyProviders.value = ['anthropic', 'openrouter']

      const wrapper = await mountSuspended(ReadAloud, { props: { variant } })

      expect((wrapper.get(testId('model')).element as HTMLSelectElement).value)
        .toBe('device')
      expect(wrapper.get(testId('description')).text())
        .toContain('nothing is billed')
      expect(wrapper.find(testId('voice')).exists()).toBe(false)
      expect(wrapper.find(testId('feminine')).exists()).toBe(false)
    },
  )

  it('keeps a voice for each of female and male', async () => {
    keyProviders.value = ['xai']

    const wrapper = await mountSuspended(ReadAloud)

    await wrapper.get(testId('voice')).setValue('ara')
    await wrapper.get(testId('masculine')).trigger('change')
    await nextTick()
    await wrapper.get(testId('feminine')).trigger('change')
    await nextTick()

    expect((wrapper.get(testId('voice')).element as HTMLSelectElement).value)
      .toBe('ara')
    expect(settings.value.voices).toEqual({ grok: { feminine: 'ara' } })
  })

  it('has no female and male switch for OpenAI and no sample', async () => {
    keyProviders.value = ['openai']

    const wrapper = await mountSuspended(ReadAloud)

    expect(wrapper.find(testId('feminine')).exists()).toBe(false)
    expect(wrapper.find(testId('sample')).exists()).toBe(false)
  })

  it('plays a sample of the picked voice', async () => {
    keyProviders.value = ['google']

    const wrapper = await mountSuspended(ReadAloud)

    await wrapper.get(testId('sample')).trigger('click')

    expect(played).toEqual([
      expect.stringMatching(/gemini-live-1\/[a-z]+[./-]/),
    ])
  })

  it('asks for the key of a saved model', async () => {
    settings.value = resolveReadAloudSettings({ model: 'grok-tts' })

    const wrapper = await mountSuspended(ReadAloud)

    expect(wrapper.get(testId('add-key')).attributes('to'))
      .toBe('/profile/keys?provider=xai')
    expect((wrapper.get(testId('model')).element as HTMLSelectElement).value)
      .toBe('grok-tts')
  })

  it('saves another model', async () => {
    keyProviders.value = ['google', 'vercel-gateway']

    const wrapper = await mountSuspended(ReadAloud)

    await wrapper.get(testId('model')).setValue('vercel:spacexai/grok-tts')

    expect(setReadAloud)
      .toHaveBeenCalledWith({ model: 'vercel:spacexai/grok-tts' })
  })
})
