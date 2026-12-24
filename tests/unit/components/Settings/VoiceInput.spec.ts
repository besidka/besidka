import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import VoiceInput from '~/components/Settings/VoiceInput.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  setVoiceInput: vi.fn(async () => true),
  isDesktop: true,
}))

const keyProviders = ref<string[] | null>(['openai', 'google'])
const voiceSettings = ref({
  model: null as string | null,
  language: null as string | null,
  holdSpace: null as boolean | null,
  noticeAckProviders: [] as string[],
  silenceNoticeSeen: false,
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceInput: computed(() => voiceSettings.value),
    setVoiceInput: mocks.setVoiceInput,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({
    hasKeyForProvider: (providerId: string) => {
      return keyProviders.value?.includes(providerId) ?? true
    },
    savedKeyProviderIds: computed(() => keyProviders.value),
  })
})
mockNuxtImport('useDevice', () => {
  return () => ({ isDesktop: mocks.isDesktop })
})

describe('Settings VoiceInput', () => {
  beforeEach(() => {
    mocks.isDesktop = true
    keyProviders.value = ['openai', 'google']
    mocks.setVoiceInput.mockClear()
    voiceSettings.value = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    }
  })

  it('saves the model, the language and hold Space', async () => {
    const wrapper = await mountSuspended(VoiceInput)

    await wrapper.get('[data-testid="voice-input-settings-model"]')
      .setValue('gpt-transcribe')
    await wrapper.get('[data-testid="voice-input-settings-language"]')
      .setValue('uk')
    await wrapper.get('[data-testid="voice-input-settings-hold-space"]')
      .setValue(false)

    expect(mocks.setVoiceInput.mock.calls).toEqual([
      [{ model: 'gpt-transcribe' }],
      [{ language: 'uk' }],
      [{ holdSpace: false }],
    ])
  })

  it('saves Auto-detect as null', async () => {
    voiceSettings.value.model = 'gpt-transcribe'
    voiceSettings.value.language = 'uk'

    const wrapper = await mountSuspended(VoiceInput)

    await wrapper.get('[data-testid="voice-input-settings-language"]')
      .setValue('')

    expect(mocks.setVoiceInput.mock.calls).toEqual([[{ language: null }]])
  })

  it('asks to choose a model with several keys and nothing saved', async () => {
    const wrapper = await mountSuspended(VoiceInput)
    const select = wrapper.get('[data-testid="voice-input-settings-model"]')
    const placeholder = select.get('option[value=""]')

    expect(wrapper.text()).not.toContain('Automatic')
    expect(placeholder.text()).toBe('Choose a model')
    expect(placeholder.attributes('disabled')).toBeDefined()
    expect((select.element as HTMLSelectElement).value).toBe('')
    expect(wrapper.get('[data-testid="voice-input-settings-model-description"]')
      .text()).toContain('Choose the model that turns your speech into text')
  })

  it('explains a saved model that lost its key', async () => {
    keyProviders.value = ['google']
    voiceSettings.value.model = 'gpt-transcribe'

    const wrapper = await mountSuspended(VoiceInput)
    const select = wrapper.get('[data-testid="voice-input-settings-model"]')

    expect((select.element as HTMLSelectElement).value).toBe('')
    const warning = wrapper.get(
      '[data-testid="voice-input-settings-model-unavailable"]',
    )

    expect(warning.classes()).toContain('text-warning')
    expect(warning.text()).toContain('GPT Transcribe needs your OpenAI key')
    expect(warning.get('a').attributes('href'))
      .toBe('/profile/keys?provider=openai')
  })

  it('offers only the keyed model when there is one key', async () => {
    keyProviders.value = ['openai']

    const wrapper = await mountSuspended(VoiceInput)
    const select = wrapper.get('[data-testid="voice-input-settings-model"]')
    const options = select.findAll('option')

    expect(options.map(option => option.attributes('value')))
      .not.toContain('')
    expect((select.element as HTMLSelectElement).value)
      .toBe('gpt-transcribe')
    expect(select.get('option[value="gemini-transcribe-1"]')
      .attributes('disabled')).toBeDefined()
    expect(select.get('option[value="gemini-transcribe-1"]').text())
      .toContain('key required')
  })

  it('points to API Keys when there is no voice key', async () => {
    keyProviders.value = []

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.get('[data-testid="voice-input-settings-model"]')
      .attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="voice-input-settings-add-key"]')
      .attributes('href')).toBe('/profile/keys')
    expect(wrapper.get('[data-testid="voice-input-settings-language"]')
      .attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="voice-input-settings-hold-space"]')
      .attributes('disabled')).toBeDefined()
  })

  it('shows no key hint before the keys load', async () => {
    keyProviders.value = null

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.find('[data-testid="voice-input-settings-add-key"]')
      .exists()).toBe(false)
  })

  it('shows when the chosen model retires', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-01') })
    keyProviders.value = ['openai', 'qwen']
    voiceSettings.value.model = 'qwen3-asr-flash'

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.get('option[value="qwen3-asr-flash"]').text())
      .toBe('Qwen3 ASR Flash (retires March 1, 2027)')
    expect(wrapper.get('[data-testid="voice-input-settings-model-retires"]')
      .text()).toContain('Scheduled to retire on March 1, 2027.')

    vi.useRealTimers()
  })

  it('warns when the replacement does not list the language', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-01') })
    keyProviders.value = ['openai', 'qwen']
    voiceSettings.value.model = 'qwen3-asr-flash'
    voiceSettings.value.language = 'uk'

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.get('[data-testid="voice-input-settings-language-warning"]')
      .text()).toBe('From March 1, 2027, dictation uses Qwen-Audio 3.1 ASR'
        + ' Flash, which does not list Ukrainian, so it can write it wrong.'
        + ' Choose another voice model for this language.')

    voiceSettings.value = { ...voiceSettings.value, language: null }
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="voice-input-settings-language-warning"]')
      .text()).toContain('does not list Ukrainian or Icelandic, so it can'
        + ' write them wrong. Choose another voice model for these languages.')

    vi.useRealTimers()
  })

  it('shows no language warning for a language on the list', async () => {
    keyProviders.value = ['openai', 'qwen']
    voiceSettings.value.model = 'qwen-audio-3.1-asr-flash'
    voiceSettings.value.language = 'de'

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper
      .find('[data-testid="voice-input-settings-language-warning"]').exists())
      .toBe(false)
  })

  it('asks for the key of a retired model that has a replacement', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-02') })
    keyProviders.value = ['openai']
    voiceSettings.value.model = 'qwen3-asr-flash'

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.text()).toContain('key')
    expect(wrapper.text()).not.toContain('was retired')

    vi.useRealTimers()
  })

  it('shows no retirement note for a model without a day', async () => {
    voiceSettings.value.model = 'gpt-transcribe'

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.find('[data-testid="voice-input-settings-model-retires"]')
      .exists()).toBe(false)
    expect(wrapper.get('option[value="gpt-transcribe"]').text())
      .toBe('GPT Transcribe')
  })

  it('hides hold Space on touch devices', async () => {
    mocks.isDesktop = false

    const wrapper = await mountSuspended(VoiceInput)

    expect(wrapper.find('[data-testid="voice-input-settings-hold-space"]')
      .exists()).toBe(false)
  })

  it('matches the page typography in the page variant', async () => {
    const wrapper = await mountSuspended(VoiceInput, {
      props: { variant: 'page' },
    })

    expect(wrapper.get('label[for$="-model"]').classes()).toContain('font-bold')
    expect(wrapper.get('[data-testid="voice-input-settings-hold-space"]')
      .classes()).not.toContain('toggle-sm')
  })
})
