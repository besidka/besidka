import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import RecordingBar from '~/components/ChatInput/VoiceInput/RecordingBar.vue'

enableAutoUnmount(afterEach)

mockNuxtImport('useMediaQuery', () => {
  return () => shallowRef(false)
})

function mountBar(props: Record<string, unknown>) {
  return mountSuspended(RecordingBar, {
    props: {
      status: 'recording',
      voice: false,
      inFlight: 0,
      readLevel: () => ({ level: 0, voice: false }),
      ...props,
    },
  })
}

function label(wrapper: Awaited<ReturnType<typeof mountBar>>) {
  return wrapper.get('[data-testid="voice-input-recording-label"]').text()
}

describe('ChatInput VoiceInput RecordingBar', () => {
  it('shows each recording state without a timer', async () => {
    expect(label(await mountBar({ status: 'requesting' })))
      .toBe('Waiting for the microphone…')
    expect(label(await mountBar({ voice: true, inFlight: 1 })))
      .toBe('Listening')
    expect(label(await mountBar({ inFlight: 1 }))).toBe('Transcribing…')
    expect(label(await mountBar({ status: 'finalizing' }))).toBe('Finishing…')

    const wrapper = await mountBar({})

    expect(wrapper.text()).not.toMatch(/\d:\d\d/)
    expect(wrapper.find('[data-testid="voice-input-waveform"]').exists())
      .toBe(true)
  })
})
