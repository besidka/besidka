import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import VoiceModelList from '~/components/ChatInput/ModelsTrigger/VoiceModelList.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  setVoiceInput: vi.fn(async () => true),
  successMessage: vi.fn(),
}))

const keyProviders = ref<string[]>(['openai'])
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
      return keyProviders.value.includes(providerId)
    },
    savedKeyProviderIds: computed(() => keyProviders.value),
  })
})
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)

function mountList() {
  return mountSuspended(VoiceModelList, {
    props: { listboxId: 'voice-list' },
  })
}

describe('ChatInput ModelsTrigger VoiceModelList', () => {
  beforeEach(() => {
    keyProviders.value = ['openai']
    voiceSettings.value = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    }
    mocks.setVoiceInput.mockReset()
    mocks.setVoiceInput.mockResolvedValue(true)
    mocks.successMessage.mockReset()
  })

  it('names the model Automatic picks now', async () => {
    keyProviders.value = ['openai', 'google']

    const wrapper = await mountList()

    expect(wrapper.get('[data-testid="voice-model-automatic"]').text())
      .toContain('Now GPT Transcribe')
  })

  it('hides Automatic with one key and shows its model as chosen', async () => {
    const wrapper = await mountList()

    expect(wrapper.find('[data-testid="voice-model-automatic"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="voice-model-gpt-transcribe"]')
      .element.closest('li')?.getAttribute('aria-selected')).toBe('true')
  })

  it('does not let a model without its key be chosen', async () => {
    const wrapper = await mountList()
    const row = wrapper.get('[data-testid="voice-model-gemini-transcribe-1"]')

    expect(row.element.tagName).toBe('DIV')
    expect(row.element.closest('li')?.getAttribute('aria-disabled'))
      .toBe('true')
    expect(row.text()).toContain('Key required')
    expect(row.element.parentElement?.className)
      .not.toContain('hover:bg-base-content/5')

    await row.trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).not.toHaveBeenCalled()
  })

  it('opens the model details with price and languages', async () => {
    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-info-gpt-transcribe"]')
      .trigger('click')

    const detail = wrapper.get('[data-testid="voice-model-detail-gpt-transcribe"]')

    expect(detail.text()).toContain('$0.0045 / minute')
    expect(detail.text()).toContain('detected automatically')
    expect(wrapper.get('[data-testid="voice-model-info-gpt-transcribe"]')
      .classes()).toContain('hitslop')
  })

  it('saves the chosen model and confirms it', async () => {
    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-gpt-transcribe"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'gpt-transcribe',
    })
    expect(mocks.successMessage)
      .toHaveBeenCalledWith('Voice input now uses GPT Transcribe')
    expect(wrapper.emitted('selected')).toHaveLength(1)
  })

  it('stays open when saving fails', async () => {
    keyProviders.value = ['openai', 'google']
    mocks.setVoiceInput.mockResolvedValue(false)

    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-automatic"]').trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({ model: null })
    expect(wrapper.emitted('selected')).toBeUndefined()
  })

  it('keeps gateway sections closed until one is opened', async () => {
    const wrapper = await mountList()
    const toggle = wrapper.get('[data-testid="voice-gateway-toggle-openrouter"]')

    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find(
      '[data-testid="voice-model-openrouter:openai/whisper-large-v3-turbo"]',
    ).exists()).toBe(false)
    expect(wrapper.find('[data-testid="voice-gateway-key-required-openrouter"]')
      .exists()).toBe(true)

    await toggle.trigger('click')

    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find(
      '[data-testid="voice-model-openrouter:openai/whisper-large-v3-turbo"]',
    ).exists()).toBe(true)
  })

  it('opens the section of a saved gateway model', async () => {
    keyProviders.value = ['openrouter']
    voiceSettings.value.model = 'openrouter:openai/whisper-large-v3-turbo'

    const wrapper = await mountList()
    const row = wrapper.get(
      '[data-testid="voice-model-openrouter:openai/whisper-large-v3-turbo"]',
    )

    expect(row.element.closest('li')?.getAttribute('aria-selected'))
      .toBe('true')
    expect(wrapper.find('[data-testid="voice-gateway-key-required-openrouter"]')
      .exists()).toBe(false)
  })

  it('saves a gateway model with its route and names the gateway', async () => {
    keyProviders.value = ['openai', 'vercel-gateway']

    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-gateway-toggle-vercel"]')
      .trigger('click')
    await wrapper.get('[data-testid="voice-model-vercel:openai/gpt-transcribe"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'vercel:openai/gpt-transcribe',
    })
    expect(mocks.successMessage.mock.calls[0]![0]).toContain('via Vercel')
  })

  it('colors the language icon by how many languages a model knows', async () => {
    const wrapper = await mountList()

    expect(wrapper.get('[data-testid="voice-model-languages-gpt-transcribe"]')
      .attributes('data-tier')).toBe('many')

    await wrapper.get('[data-testid="voice-gateway-toggle-openrouter"]')
      .trigger('click')

    expect(wrapper.get(
      '[data-testid="voice-model-languages-openrouter:meta/muse-voice-transcribe-1.0"]',
    ).attributes('data-tier')).toBe('unknown')
  })
})
