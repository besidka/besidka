import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import Notice from '~/components/ChatInput/VoiceCall/Notice.vue'
import type { VoiceCallNotice } from '~/types/voice-call'

enableAutoUnmount(afterEach)

function mountNotice(notice: VoiceCallNotice) {
  return mountSuspended(Notice, { props: { notice } })
}

describe('ChatInput VoiceCall Notice', () => {
  it('asks before the first voice chat goes to a provider', async () => {
    const wrapper = await mountNotice({
      kind: 'first-use',
      recipients: 'OpenAI',
    })

    expect(wrapper.text()).toContain('Your voice goes to OpenAI with your own')
    expect(wrapper.text()).toContain('the last messages of this chat')
    expect(wrapper.get('a').attributes('to'))
      .toBe('/privacy-policy#voice-chats')

    await wrapper.get('[data-testid="voice-call-notice-start"]')
      .trigger('click')
    await wrapper.get('[data-testid="voice-call-notice-dismiss"]')
      .trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })

  it('leads to the key when it is missing or refused', async () => {
    const missing = await mountNotice({ kind: 'no-key', model: null })

    expect(missing.get('[data-testid="voice-call-notice-add-key"]')
      .attributes('to')).toBe('/profile/keys?provider=openai')

    const refused = await mountNotice({
      kind: 'failed',
      message: 'OpenAI refused the key.',
      fix: 'Check it.',
      keyProvider: 'google',
    })

    expect(refused.text()).toContain('OpenAI refused the key. Check it.')
    expect(refused.get('[data-testid="voice-call-notice-open-keys"]')
      .attributes('to')).toBe('/profile/keys?provider=google')

    const picked = await mountNotice({
      kind: 'no-key',
      model: { route: 'google', providerName: 'Google' },
    })

    expect(picked.text()).toContain('needs a key from Google')
    expect(picked.get('[data-testid="voice-call-notice-add-key"]')
      .attributes('to')).toBe('/profile/keys?provider=google')
  })

  it('leads to Preferences when a gateway model has to be picked', async () => {
    const wrapper = await mountNotice({
      kind: 'pick-model',
      modelName: 'GPT-Live 1.2',
      providerName: 'Vercel AI Gateway',
    })

    expect(wrapper.text()).toContain('Pick GPT-Live 1.2 (Vercel AI Gateway)')
    expect(wrapper.find('[data-testid="voice-call-notice-add-key"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="voice-call-notice-pick-model"]')
      .attributes('to')).toBe('/profile/preferences#voice-input')
  })

  it('names both services of a voice chat without a live model', async () => {
    const wrapper = await mountNotice({
      kind: 'first-use-chained',
      dictation: 'DeepSeek',
      speech: 'OpenRouter and on to ElevenLabs',
      dataNote: 'A note.',
    })

    expect(wrapper.text()).toContain('Your voice goes to DeepSeek')
    expect(wrapper.text())
      .toContain('The answers go to OpenRouter and on to ElevenLabs')
    expect(wrapper.text()).toContain('does not keep the audio. A note.')

    await wrapper.get('[data-testid="voice-call-notice-start"]')
      .trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
  })

  it('says that the text stays on a device that reads', async () => {
    const wrapper = await mountNotice({
      kind: 'first-use-chained',
      dictation: 'DeepSeek',
      speech: null,
      dataNote: '',
    })

    expect(wrapper.text()).toContain('goes to no voice provider')
  })

  it.each<[VoiceCallNotice, string, string]>([
    [
      { kind: 'pick-dictation' },
      'voice-call-notice-pick-model',
      '/profile/preferences#voice-input',
    ],
    [
      { kind: 'no-device-voice' },
      'voice-call-notice-pick-model',
      '/profile/preferences#voice-input',
    ],
    [
      { kind: 'no-speech-key', route: 'xai', providerName: 'xAI' },
      'voice-call-notice-add-key',
      '/profile/keys?provider=xai',
    ],
  ])('leads from %o to the place that fixes it', async (notice, id, to) => {
    const wrapper = await mountNotice(notice)

    expect(wrapper.get(`[data-testid="${id}"]`).attributes('to')).toBe(to)
  })

  it.each<[VoiceCallNotice, string]>([
    [{ kind: 'ended', reason: 'limit' }, '30-minute limit'],
    [{ kind: 'ended', reason: 'connection-lost' }, 'connection was lost'],
    [{ kind: 'ended', reason: 'provider' }, 'The voice service ended'],
    [{ kind: 'ended', reason: 'replaced' }, 'you started another one'],
    [{ kind: 'busy' }, 'in use by another app'],
  ])('explains %o', async (notice, text) => {
    const wrapper = await mountNotice(notice)

    expect(wrapper.text()).toContain(text)
  })
})
