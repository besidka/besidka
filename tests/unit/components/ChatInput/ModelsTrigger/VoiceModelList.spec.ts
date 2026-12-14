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
    const wrapper = await mountList()

    expect(wrapper.get('[data-testid="voice-model-automatic"]').text())
      .toContain('Now GPT Transcribe')
  })

  it('says a key is needed when Automatic has nothing to use', async () => {
    keyProviders.value = []

    const wrapper = await mountList()

    expect(wrapper.get('[data-testid="voice-model-automatic"]').text())
      .toContain('Needs an OpenAI or Google key')
    expect(wrapper.findAll('[data-testid="voice-model-key-required"]').length)
      .toBeGreaterThan(0)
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
    mocks.setVoiceInput.mockResolvedValue(false)

    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-automatic"]').trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({ model: null })
    expect(wrapper.emitted('selected')).toBeUndefined()
  })
})
