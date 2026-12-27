import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import Notice from '~/components/ChatInput/VoiceInput/Notice.vue'
import type { VoiceInputNotice } from '~/composables/voice-input'

enableAutoUnmount(afterEach)

function mountNotice(notice: VoiceInputNotice) {
  return mountSuspended(Notice, { props: { notice } })
}

describe('ChatInput VoiceInput Notice', () => {
  it('asks before the first recording goes to a provider', async () => {
    const wrapper = await mountNotice({
      kind: 'first-use',
      provider: 'openai',
      providerName: 'OpenAI',
      modelName: 'GPT Transcribe',
    })

    expect(wrapper.get('[data-testid="voice-input-notice-text"]').text())
      .toContain('Your recording goes to OpenAI with your own key')
    expect(wrapper.get('[data-testid="voice-input-notice-text"] a')
      .attributes('to')).toBe('/privacy-policy#voice-input')
    expect(wrapper.get('[data-testid="voice-input-notice-dismiss"]').text())
      .toBe('Not now')

    await wrapper.get('[data-testid="voice-input-notice-start"]')
      .trigger('click')
    await wrapper.get('[data-testid="voice-input-notice-dismiss"]')
      .trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })

  it('tells which model replaced a retired one', async () => {
    const wrapper = await mountNotice({
      kind: 'model-replaced',
      modelId: 'qwen-audio-3.1-asr-flash',
      modelName: 'Qwen-Audio 3.1 ASR Flash',
      replacedName: 'Qwen3 ASR Flash',
      unlistedLanguages: ['uk', 'is'],
    })

    expect(wrapper.get('[data-testid="voice-input-notice-text"]').text())
      .toBe('Qwen3 ASR Flash was retired. Dictation now uses Qwen-Audio 3.1'
        + ' ASR Flash. It does not list Ukrainian or Icelandic, so it can'
        + ' write them wrong.')

    await wrapper.get('[data-testid="voice-input-notice-continue"]')
      .trigger('click')
    await wrapper.get('[data-testid="voice-input-notice-choose-model"]')
      .trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(wrapper.emitted('chooseModel')).toHaveLength(1)

    await wrapper.setProps({
      notice: {
        kind: 'model-replaced',
        modelId: 'qwen-audio-3.1-asr-flash',
        modelName: 'Qwen-Audio 3.1 ASR Flash',
        replacedName: 'Qwen3 ASR Flash',
        unlistedLanguages: [],
      },
    })

    expect(wrapper.get('[data-testid="voice-input-notice-text"]').text())
      .toBe('Qwen3 ASR Flash was retired. Dictation now uses Qwen-Audio 3.1'
        + ' ASR Flash.')
  })

  it('offers Retry for failed phrases', async () => {
    const wrapper = await mountNotice({
      kind: 'failed',
      count: 2,
      message: 'Provider timed out',
    })

    expect(wrapper.text())
      .toContain('2 phrases could not be transcribed. Provider timed out')

    await wrapper.get('[data-testid="voice-input-notice-retry"]')
      .trigger('click')

    expect(wrapper.emitted('retry')).toHaveLength(1)
  })

  it('asks to choose a model for each reason', async () => {
    const several = await mountNotice({
      kind: 'choose-model',
      reason: 'several',
    })

    expect(several.get('[data-testid="voice-input-notice-text"]').text())
      .toBe('Choose a voice model first.')
    expect(several.find('[data-testid="voice-input-notice-add-missing-key"]')
      .exists()).toBe(false)

    await several.get('[data-testid="voice-input-notice-choose-model"]')
      .trigger('click')

    expect(several.emitted('chooseModel')).toHaveLength(1)

    const gateway = await mountNotice({
      kind: 'choose-model',
      reason: 'gateway',
    })

    expect(gateway.text()).toContain('under your gateway')

    const missingKey = await mountNotice({
      kind: 'choose-model',
      reason: 'unavailable',
      modelName: 'GPT Transcribe',
      missingKeyRoute: 'openai',
    })

    expect(missingKey.text())
      .toContain('GPT Transcribe has no key here. Add your OpenAI key or choose')
    expect(missingKey.get('[data-testid="voice-input-notice-add-missing-key"]')
      .attributes('href')).toBe('/profile/keys?provider=openai')

    const retired = await mountNotice({
      kind: 'choose-model',
      reason: 'unavailable',
      modelName: 'Old Transcribe',
    })

    expect(retired.text())
      .toContain('Old Transcribe was retired. Choose another voice model.')
  })

  it('links to the keys page when no key can transcribe', async () => {
    const wrapper = await mountNotice({ kind: 'no-key' })

    expect(wrapper.get('[data-testid="voice-input-notice-add-key"]')
      .attributes('href')).toBe('/profile/keys?provider=openai')
  })

  it('shows the fix and links to the provider keys for a key problem', async () => {
    const wrapper = await mountNotice({
      kind: 'key-problem',
      provider: 'google',
      message: 'Your Google AI Studio key has expired',
      fix: 'Create a new key and replace the old one on the API Keys page.',
    })

    expect(wrapper.text()).toContain(
      'Your Google AI Studio key has expired. Create a new key',
    )
    expect(wrapper.get('[data-testid="voice-input-notice-open-keys"]')
      .attributes('href')).toBe('/profile/keys?provider=google')
    expect(wrapper.find('[data-testid="voice-input-notice-retry"]').exists())
      .toBe(false)
  })

  it('says when another app holds the microphone', async () => {
    const wrapper = await mountNotice({ kind: 'busy' })

    expect(wrapper.text()).toContain('in use by another app')
  })

  it.each([
    ['silence', 'after a few seconds without speech'],
    ['limit', 'at the 5-minute limit'],
    ['hidden', 'went to the background'],
    ['slow', 'too slow to keep up'],
  ] as const)('explains a stop for %s', async (reason, text) => {
    const wrapper = await mountNotice({ kind: 'interrupted', reason })

    expect(wrapper.text()).toContain(text)
  })

  it('gives every small action a 48 px tap area', async () => {
    const wrapper = await mountNotice({
      kind: 'first-use',
      provider: 'google',
      providerName: 'Google',
      modelName: 'Gemini',
    })

    for (const button of wrapper.findAll('.btn-xs')) {
      expect(button.classes()).toContain('hitslop')
    }
  })
})
