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
mockNuxtImport('useDevice', () => {
  return () => ({ isDesktop: mocks.isDesktop })
})

describe('Settings VoiceInput', () => {
  beforeEach(() => {
    mocks.isDesktop = true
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

  it('saves Automatic and Auto-detect as null', async () => {
    voiceSettings.value.model = 'gpt-transcribe'
    voiceSettings.value.language = 'uk'

    const wrapper = await mountSuspended(VoiceInput)

    await wrapper.get('[data-testid="voice-input-settings-model"]')
      .setValue('')
    await wrapper.get('[data-testid="voice-input-settings-language"]')
      .setValue('')

    expect(mocks.setVoiceInput.mock.calls).toEqual([
      [{ model: null }],
      [{ language: null }],
    ])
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
