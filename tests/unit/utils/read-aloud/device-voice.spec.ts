import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  findDeviceVoice,
  isDeviceVoiceMissing,
  isDeviceVoiceSupported,
  speakWithDevice,
  stopDeviceVoice,
} from '~/utils/read-aloud/device-voice'

const synthesis = {
  speaking: false,
  pending: false,
  paused: false,
  voices: [] as object[],
  getVoices: () => synthesis.voices,
  speak: vi.fn(),
  cancel: vi.fn(),
  resume: vi.fn(),
}

class FakeUtterance {
  onstart?: () => void
  onend?: () => void
  onerror?: () => void
  constructor(public text: string) {}
}

beforeEach(() => {
  synthesis.speaking = false
  synthesis.voices = [
    { name: 'Google', lang: 'uk-UA', localService: false },
    { name: 'Lesya', lang: 'uk-UA', localService: true },
    { name: 'Daniel', lang: 'en-GB', localService: true, default: true },
    { name: 'Samantha', lang: 'en_US', localService: true },
  ]
  synthesis.speak.mockReset()
  synthesis.cancel.mockReset()
  vi.stubGlobal('window', { speechSynthesis: synthesis })
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
})

afterEach(() => {
  stopDeviceVoice()
  vi.unstubAllGlobals()
})

describe('the voice of the device', () => {
  it('never uses a voice that sends the text away', () => {
    expect(findDeviceVoice('uk')?.name).toBe('Lesya')

    synthesis.voices = [synthesis.voices[0]!]

    expect(findDeviceVoice('uk')).toBeNull()
  })

  it('is missing only when the browser has given its list', () => {
    expect(isDeviceVoiceMissing(['uk'])).toBe(false)
    expect(isDeviceVoiceMissing(['ja', 'en-US'])).toBe(false)
    expect(isDeviceVoiceMissing(['ja-JP'])).toBe(true)

    synthesis.voices = []

    expect(isDeviceVoiceMissing(['ja-JP'])).toBe(false)
  })

  it('takes the region of the user first', () => {
    vi.stubGlobal('navigator', { languages: ['en-US'] })

    expect(findDeviceVoice('en')?.name).toBe('Samantha')
  })

  it('has no voice for a language that is not installed', () => {
    expect(findDeviceVoice('ja')).toBeNull()
  })

  it('stays quiet about a reading that was stopped', () => {
    const speech = {
      voice: synthesis.voices[1] as SpeechSynthesisVoice,
      text: 'Hello',
      onStart: vi.fn(),
      onEnd: vi.fn(),
      onError: vi.fn(),
    }

    speakWithDevice(speech)

    const utterance = synthesis.speak.mock.calls[0]![0] as FakeUtterance

    utterance.onstart!()
    synthesis.speaking = true
    stopDeviceVoice()
    utterance.onend!()
    utterance.onerror!()

    expect(speech.onStart).toHaveBeenCalledOnce()
    expect(speech.onEnd).not.toHaveBeenCalled()
    expect(speech.onError).not.toHaveBeenCalled()
    expect(synthesis.cancel).toHaveBeenCalledOnce()
  })

  it('knows a browser without voices', () => {
    vi.stubGlobal('SpeechSynthesisUtterance', undefined)

    expect(isDeviceVoiceSupported()).toBe(false)
    expect(findDeviceVoice('en')).toBeNull()
  })
})
