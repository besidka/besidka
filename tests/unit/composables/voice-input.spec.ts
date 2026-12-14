import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref, shallowRef } from 'vue'
import type { TextSnapshot } from '~/composables/markdown-textarea'
import { useVoiceInput } from '~/composables/voice-input'
import type { VoiceInputFrame } from '~/utils/voice-input/vad'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  errorMessage: vi.fn(),
  setVoiceInput: vi.fn(),
  captureStop: vi.fn(),
  startCapture: vi.fn(),
  isInAppBrowser: vi.fn(() => false),
}))

const isFeatureActive = ref<boolean>(true)
const hasKey = ref<boolean>(true)
const voiceSettings = ref({
  model: null as string | null,
  language: null as string | null,
  holdSpace: null as boolean | null,
  noticeAckProviders: ['openai', 'google'] as string[],
})

mockNuxtImport('useFeature', () => {
  return () => computed(() => ({
    enabled: isFeatureActive.value,
    active: isFeatureActive.value,
    variant: null,
  }))
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceInput: computed(() => voiceSettings.value),
    setVoiceInput: mocks.setVoiceInput,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({
    hasKeyForProvider: () => hasKey.value,
  })
})
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)

vi.mock('~/composables/ios-in-app-browser', () => ({
  isIosInAppBrowser: mocks.isInAppBrowser,
}))

vi.mock('~/utils/voice-input/capture', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('~/utils/voice-input/capture')
  >()

  return {
    ...actual,
    isVoiceInputCaptureSupported: () => true,
    createVoiceInputAudioContext: () => ({ sampleRate: 16_000 }),
    startVoiceInputCapture: mocks.startCapture,
  }
})

const SAMPLE_RATE = 16_000
const FRAME_SAMPLES = 480

let pushFrame: ((frame: VoiceInputFrame) => void) | null = null
let endCapture: (() => void) | null = null

function frames(rms: number, seconds: number) {
  const count = Math.round(seconds * SAMPLE_RATE / FRAME_SAMPLES)

  for (let index = 0; index < count; index += 1) {
    pushFrame?.({
      samples: new Float32Array(FRAME_SAMPLES).fill(rms),
      rms,
    })
  }
}

function speakPhrase() {
  frames(0.001, 0.6)
  frames(0.1, 1.2)
  frames(0.001, 0.9)
}

function transcription(text: string) {
  return {
    text,
    usage: {
      model: 'gpt-transcribe',
      provider: 'openai',
      seconds: 2,
      characters: text.length,
      cost: 0.0002,
    },
  }
}

async function mountVoiceInput(initialValue = '') {
  const textarea = document.createElement('textarea')

  textarea.value = initialValue
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.setSelectionRange(initialValue.length, initialValue.length)

  const textareaRef = shallowRef<HTMLTextAreaElement | null>(textarea)
  const insertText = vi.fn((text: string, snapshot?: TextSnapshot) => {
    const base = snapshot?.value ?? textarea.value
    const start = snapshot?.start ?? textarea.selectionStart
    const end = snapshot?.end ?? textarea.selectionEnd

    textarea.value = `${base.slice(0, start)}${text}${base.slice(end)}`
    textarea.setSelectionRange(start + text.length, start + text.length)
  })
  let result: ReturnType<typeof useVoiceInput> | null = null

  await mountSuspended(defineComponent({
    setup() {
      result = useVoiceInput({
        textarea: textareaRef,
        insertText,
        maxLength: 200,
        isDesktop: true,
      })

      return () => null
    },
  }))

  return {
    voice: result as unknown as ReturnType<typeof useVoiceInput>,
    textarea,
    insertText,
  }
}

function keyboard(type: 'keydown' | 'keyup', init: KeyboardEventInit = {}) {
  return new KeyboardEvent(type, {
    key: ' ',
    cancelable: true,
    ...init,
  })
}

describe('useVoiceInput', () => {
  beforeEach(() => {
    isFeatureActive.value = true
    hasKey.value = true
    voiceSettings.value = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: ['openai', 'google'],
    }
    mocks.fetch.mockReset()
    mocks.errorMessage.mockReset()
    mocks.setVoiceInput.mockReset()
    mocks.captureStop.mockReset()
    mocks.isInAppBrowser.mockReturnValue(false)
    mocks.startCapture.mockReset()
    mocks.startCapture.mockImplementation(async (_context, options) => {
      pushFrame = options.onFrame
      endCapture = options.onEnd

      return { sampleRate: SAMPLE_RATE, stop: mocks.captureStop }
    })
    pushFrame = null
    endCapture = null
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('stays off while the feature is off', async () => {
    isFeatureActive.value = false

    const { voice } = await mountVoiceInput()

    expect(voice.isAvailable.value).toBe(false)

    await voice.start()

    expect(mocks.startCapture).not.toHaveBeenCalled()
    expect(voice.status.value).toBe('idle')
  })

  it('asks for a key when no voice model can run', async () => {
    hasKey.value = false

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toEqual({ kind: 'no-key' })
    expect(mocks.startCapture).not.toHaveBeenCalled()
  })

  it('explains in-app browsers instead of starting', async () => {
    mocks.isInAppBrowser.mockReturnValue(true)

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toEqual({ kind: 'in-app-browser' })
  })

  it('shows the first-use notice, then starts and saves the consent', async () => {
    voiceSettings.value.noticeAckProviders = []

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toMatchObject({
      kind: 'first-use',
      provider: 'openai',
    })
    expect(mocks.startCapture).not.toHaveBeenCalled()

    await voice.acknowledgeAndStart()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      noticeAckProviders: ['openai'],
    })
    expect(voice.status.value).toBe('recording')
    expect(voice.notice.value).toBeNull()
  })

  it('inserts each phrase at the caret and records its usage', async () => {
    mocks.fetch.mockResolvedValueOnce(transcription('Hello there'))

    const { voice, textarea } = await mountVoiceInput('Note:')

    await voice.start()

    expect(voice.status.value).toBe('recording')

    speakPhrase()
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledTimes(1)

    const [url, request] = mocks.fetch.mock.calls[0] ?? []
    const body = request.body as FormData
    const meta = JSON.parse(body.get('meta') as string)

    expect(url).toBe('/api/v1/voice-input/transcriptions')
    expect(body.get('audio')).toBeInstanceOf(Blob)
    expect(meta).toMatchObject({ sequence: 0 })
    expect(meta.dictationId).toMatch(/^[0-9a-z]{26}$/)
    expect(textarea.value).toBe('Note: Hello there')

    await voice.stop()

    expect(voice.status.value).toBe('idle')
    expect(mocks.captureStop).toHaveBeenCalled()
    expect(voice.notice.value).toBeNull()

    const composer = useComposerVoiceInput()

    expect(composer.take()).toEqual([expect.objectContaining({
      model: 'gpt-transcribe',
      requests: 1,
    })])
  })

  it('sends the chosen language and earlier text as context', async () => {
    voiceSettings.value.language = 'uk'
    mocks.fetch
      .mockResolvedValueOnce(transcription('Перша фраза.'))
      .mockResolvedValueOnce(transcription('Друга.'))

    const { voice, textarea } = await mountVoiceInput()

    await voice.start()
    speakPhrase()
    await flushPromises()
    speakPhrase()
    await flushPromises()

    const secondMeta = JSON.parse(
      (mocks.fetch.mock.calls[1]?.[1].body as FormData).get('meta') as string,
    )

    expect(secondMeta).toMatchObject({
      sequence: 1,
      language: 'uk',
      context: 'Перша фраза.',
    })
    expect(textarea.value).toBe('Перша фраза. Друга.')

    await voice.stop()
    useComposerVoiceInput().clear()
  })

  it('never sends a request for silence', async () => {
    const { voice } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 5)
    await voice.stop()

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('stops and asks for a key when the route answers 422', async () => {
    mocks.fetch.mockRejectedValueOnce(Object.assign(new Error('No key'), {
      status: 422,
      statusCode: 422,
    }))

    const { voice } = await mountVoiceInput()

    await voice.start()
    speakPhrase()
    await flushPromises()
    await flushPromises()

    expect(voice.notice.value).toEqual({ kind: 'no-key' })
    expect(voice.status.value).toBe('idle')
  })

  it('keeps a failed phrase for Retry', async () => {
    mocks.fetch
      .mockRejectedValueOnce(Object.assign(new Error('Provider failed'), {
        status: 502,
        statusCode: 502,
      }))
      .mockResolvedValueOnce(transcription('Back again'))

    const { voice, textarea } = await mountVoiceInput()

    await voice.start()
    speakPhrase()
    await flushPromises()

    expect(voice.notice.value).toMatchObject({ kind: 'failed', count: 1 })

    voice.retryFailed()
    await flushPromises()

    expect(textarea.value).toBe('Back again')
    expect(voice.notice.value).toBeNull()

    await voice.stop()
    useComposerVoiceInput().clear()
  })

  it('shows the denied notice when the microphone is blocked', async () => {
    const { VoiceInputPermissionError } = await import(
      '~/utils/voice-input/capture'
    )

    mocks.startCapture.mockRejectedValueOnce(
      new VoiceInputPermissionError('Microphone blocked', 'denied'),
    )

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({ kind: 'denied' })
  })

  it('stops with a notice when the page is hidden', async () => {
    const { voice } = await mountVoiceInput()

    await voice.start()
    window.dispatchEvent(new Event('pagehide'))
    await flushPromises()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({
      kind: 'interrupted',
      reason: 'hidden',
    })
  })

  it('stops when the microphone goes away', async () => {
    const { voice } = await mountVoiceInput()

    await voice.start()
    endCapture?.()
    await flushPromises()

    expect(voice.notice.value).toEqual({
      kind: 'interrupted',
      reason: 'device',
    })
  })

  it('removes the recording text on cancel when nothing was edited', async () => {
    mocks.fetch.mockResolvedValueOnce(transcription('Drop me'))

    const { voice, textarea } = await mountVoiceInput('Keep')

    await voice.start()
    speakPhrase()
    await flushPromises()

    expect(textarea.value).toBe('Keep Drop me')

    await voice.cancel()

    expect(textarea.value).toBe('Keep')
    expect(voice.status.value).toBe('idle')
    useComposerVoiceInput().clear()
  })

  it('keeps the text on cancel after the user edited it', async () => {
    mocks.fetch.mockResolvedValueOnce(transcription('Mine now'))

    const { voice, textarea } = await mountVoiceInput()

    await voice.start()
    speakPhrase()
    await flushPromises()
    textarea.value = 'Mine now, edited'
    await voice.cancel()

    expect(textarea.value).toBe('Mine now, edited')
    useComposerVoiceInput().clear()
  })

  describe('hold Space', () => {
    it('types a space on a tap', async () => {
      vi.useFakeTimers()

      const { voice, insertText } = await mountVoiceInput()
      const keydown = keyboard('keydown')

      expect(voice.onTextareaKeydown(keydown)).toBe(true)
      expect(keydown.defaultPrevented).toBe(true)

      window.dispatchEvent(keyboard('keyup'))

      expect(insertText).toHaveBeenCalledWith(' ')
      expect(mocks.startCapture).not.toHaveBeenCalled()
    })

    it('records while Space is held and stops on release', async () => {
      vi.useFakeTimers()

      const { voice } = await mountVoiceInput()

      voice.onTextareaKeydown(keyboard('keydown'))
      expect(voice.onTextareaKeydown(keyboard('keydown', {
        repeat: true,
      }))).toBe(true)

      await vi.advanceTimersByTimeAsync(350)

      expect(voice.status.value).toBe('recording')

      window.dispatchEvent(keyboard('keyup'))
      await vi.advanceTimersByTimeAsync(0)

      expect(voice.status.value).toBe('idle')
    })

    it('ignores Space with a modifier, in a word or with a selection', async () => {
      const { voice, textarea } = await mountVoiceInput('word')

      expect(voice.onTextareaKeydown(keyboard('keydown', {
        shiftKey: true,
      }))).toBe(false)
      expect(voice.onTextareaKeydown(keyboard('keydown'))).toBe(false)

      textarea.value = 'word '
      textarea.setSelectionRange(0, 5)

      expect(voice.onTextareaKeydown(keyboard('keydown'))).toBe(false)
      expect(voice.onTextareaKeydown(keyboard('keydown', {
        key: 'a',
      }))).toBe(false)
    })

    it('ignores Space while composing text with an IME', async () => {
      const { voice } = await mountVoiceInput()

      expect(voice.onTextareaKeydown(keyboard('keydown', {
        isComposing: true,
      }))).toBe(false)
    })

    it('is off when the setting is off', async () => {
      voiceSettings.value.holdSpace = false

      const { voice } = await mountVoiceInput()

      expect(voice.isHoldSpaceEnabled.value).toBe(false)
      expect(voice.onTextareaKeydown(keyboard('keydown'))).toBe(false)
    })

    it('stops when the textarea loses focus mid-hold', async () => {
      vi.useFakeTimers()

      const { voice } = await mountVoiceInput()

      voice.onTextareaKeydown(keyboard('keydown'))
      await vi.advanceTimersByTimeAsync(350)

      expect(voice.status.value).toBe('recording')

      voice.onTextareaBlur()
      await vi.advanceTimersByTimeAsync(0)

      expect(voice.status.value).toBe('idle')
    })
  })
})
