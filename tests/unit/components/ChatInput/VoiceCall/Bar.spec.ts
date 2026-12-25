import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import Bar from '~/components/ChatInput/VoiceCall/Bar.vue'
import type { VoiceCallStatus } from '~/types/voice-call'

enableAutoUnmount(afterEach)

function mountBar(
  status: VoiceCallStatus,
  isMuted: boolean = false,
  isSoundBlocked: boolean = false,
) {
  return mountSuspended(Bar, {
    props: {
      status,
      isMuted,
      isSoundBlocked,
      elapsedSeconds: 84,
      cost: 0.07,
      voiceName: 'Gleam',
      readLevel: () => ({ level: 0, voice: false }),
    },
  })
}

describe('ChatInput VoiceCall Bar', () => {
  it('shows the time, the estimated cost and the voice', async () => {
    const wrapper = await mountBar('listening')

    expect(wrapper.get('[data-testid="voice-call-details"]').text())
      .toBe('1:24 · ~$0.070 · Gleam')
  })

  it.each<[VoiceCallStatus, boolean, string]>([
    ['connecting', false, 'Connecting…'],
    ['listening', false, 'Listening'],
    ['listening', true, 'Muted'],
    ['thinking', false, 'Thinking…'],
    ['speaking', false, 'Speaking'],
    ['standby', false, 'Paused, speak to go on'],
    ['standby', true, 'Paused, muted'],
  ])('names the state %s (muted: %s)', async (status, isMuted, label) => {
    const wrapper = await mountBar(status, isMuted)

    expect(wrapper.get('[data-testid="voice-call-label"]').text())
      .toBe(label)
  })

  it('asks for a tap when the browser blocked the sound', async () => {
    const wrapper = await mountBar('speaking', false, true)

    expect(wrapper.get('[data-testid="voice-call-label"]').text())
      .toBe('Tap to hear the voice')
  })

  it('offers to stop the answer only while there is one', async () => {
    const wrapper = await mountBar('listening')

    expect(wrapper.find('[data-testid="voice-call-stop-answer"]').exists())
      .toBe(false)

    await wrapper.setProps({ status: 'speaking' })
    await wrapper.get('[data-testid="voice-call-stop-answer"]')
      .trigger('click')
    await wrapper.get('[data-testid="voice-call-mute"]').trigger('click')
    await wrapper.get('[data-testid="voice-call-end"]').trigger('click')

    expect(wrapper.emitted('stop-answer')).toHaveLength(1)
    expect(wrapper.emitted('toggle-mute')).toHaveLength(1)
    expect(wrapper.emitted('end')).toHaveLength(1)
  })

  it('can be ended while it still connects', async () => {
    const wrapper = await mountBar('idle')

    await wrapper.get('[data-testid="voice-call-end"]').trigger('click')

    expect(wrapper.emitted('end')).toHaveLength(1)
    expect(wrapper.get('[data-testid="voice-call-mute"]').element.tagName)
      .toBe('SPAN')
  })
})
