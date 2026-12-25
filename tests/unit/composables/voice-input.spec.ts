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
  successMessage: vi.fn(),
  setVoiceInput: vi.fn(),
  captureStop: vi.fn(),
  startCapture: vi.fn(),
  isInAppBrowser: vi.fn(() => false),
  openTransferModal: vi.fn(async () => true),
  handleConsentError: vi.fn(async () => true),
  loadConsent: vi.fn(async () => null),
}))

const isFeatureActive = ref<boolean>(true)
const hasKey = ref<boolean>(true)
const keyProviderIds = ref<string[] | null>(null)
const isVoiceTransferGranted = ref<boolean>(true)
const consentState = ref<object | null>({ status: 'current' })
const voiceSettings = ref({
  model: null as string | null,
  language: null as string | null,
  holdSpace: null as boolean | null,
  noticeAckProviders: ['openai', 'google'] as string[],
  silenceNoticeSeen: false,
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
    savedKeyProviderIds: computed(() => {
      if (keyProviderIds.value) {
        return keyProviderIds.value
      }

      return hasKey.value ? ['openai'] : []
    }),
  })
})
mockNuxtImport('useLegalConsent', () => {
  return () => ({
    state: consentState,
    load: mocks.loadConsent,
    isVoiceTransferGranted: () => isVoiceTransferGranted.value,
    openTransferModal: mocks.openTransferModal,
    handleConsentError: mocks.handleConsentError,
  })
})
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)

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

function typeSpace(textarea: HTMLTextAreaElement) {
  const caret = textarea.selectionStart

  textarea.value = `${textarea.value.slice(0, caret)} `
    + textarea.value.slice(caret)
  textarea.setSelectionRange(caret + 1, caret + 1)
}

describe('useVoiceInput', () => {
  beforeEach(() => {
    isFeatureActive.value = true
    hasKey.value = true
    keyProviderIds.value = null
    isVoiceTransferGranted.value = true
    consentState.value = { status: 'current' }
    mocks.loadConsent.mockReset()
    mocks.loadConsent.mockResolvedValue(null)
    mocks.openTransferModal.mockClear()
    mocks.handleConsentError.mockClear()
    voiceSettings.value = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: ['openai', 'google'],
      silenceNoticeSeen: false,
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

  it('is not available without an OpenAI or Google key', async () => {
    hasKey.value = false

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.isAvailable.value).toBe(false)
    expect(voice.notice.value).toBeNull()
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

  describe('after a model was replaced', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-02') })
      keyProviderIds.value = ['qwen']
      voiceSettings.value.noticeAckProviders = ['qwen']
    })

    it('tells about the new model before the first dictation', async () => {
      voiceSettings.value.model = 'qwen3-asr-flash'
      voiceSettings.value.language = 'uk'

      const { voice } = await mountVoiceInput()

      await voice.start()

      expect(voice.notice.value).toEqual({
        kind: 'model-replaced',
        modelId: 'qwen-audio-3.1-asr-flash',
        modelName: 'Qwen-Audio 3.1 ASR Flash',
        replacedName: 'Qwen3 ASR Flash',
        unlistedLanguages: ['uk'],
      })
      expect(mocks.startCapture).not.toHaveBeenCalled()

      await voice.acknowledgeAndStart()

      expect(mocks.setVoiceInput).toHaveBeenCalledWith({
        model: 'qwen-audio-3.1-asr-flash',
      })
      expect(voice.status.value).toBe('recording')
      expect(voice.notice.value).toBeNull()
    })

    it('names the lost languages with Auto-detect and nothing saved',
      async () => {
        const { voice } = await mountVoiceInput()

        await voice.start()

        expect(voice.notice.value).toMatchObject({
          kind: 'model-replaced',
          unlistedLanguages: ['uk', 'is'],
        })
        expect(mocks.startCapture).not.toHaveBeenCalled()
      })

    it('names no language when the new model lists the set one', async () => {
      voiceSettings.value.model = 'qwen3-asr-flash'
      voiceSettings.value.language = 'de'

      const { voice } = await mountVoiceInput()

      await voice.start()

      expect(voice.notice.value).toMatchObject({
        kind: 'model-replaced',
        unlistedLanguages: [],
      })
    })

    it('starts at once when the new model is saved', async () => {
      voiceSettings.value.model = 'qwen-audio-3.1-asr-flash'

      const { voice } = await mountVoiceInput()

      await voice.start()

      expect(voice.notice.value).toBeNull()
      expect(voice.status.value).toBe('recording')
    })

    it('keeps the new model for a user who starts after the change',
      async () => {
        voiceSettings.value.noticeAckProviders = []
        isVoiceTransferGranted.value = false

        const { voice } = await mountVoiceInput()

        await voice.start()
        await flushPromises()

        expect(mocks.setVoiceInput).toHaveBeenCalledWith({
          noticeAckProviders: ['qwen'],
          model: 'qwen-audio-3.1-asr-flash',
        })
      })

    it('says nothing before the day', async () => {
      vi.setSystemTime(new Date('2027-02-28'))
      voiceSettings.value.model = 'qwen3-asr-flash'

      const { voice } = await mountVoiceInput()

      await voice.start()

      expect(voice.notice.value).toBeNull()
      expect(voice.status.value).toBe('recording')
    })
  })

  it('asks the voice transfer consent before recording to DeepSeek',
    async () => {
      keyProviderIds.value = ['deepseek']
      isVoiceTransferGranted.value = false
      voiceSettings.value.noticeAckProviders = []

      const { voice } = await mountVoiceInput()

      await voice.start()
      await flushPromises()

      expect(mocks.openTransferModal).toHaveBeenCalledWith({
        providerId: 'deepseek',
        context: 'voice',
      })
      expect(mocks.startCapture).not.toHaveBeenCalled()
      expect(voice.notice.value).toBeNull()
      expect(mocks.setVoiceInput).toHaveBeenCalledWith({
        noticeAckProviders: ['deepseek'],
      })
      expect(mocks.successMessage).toHaveBeenCalledWith(
        'Consent saved',
        'Tap the microphone to start.',
      )
    })

  it('loads the consent state before the first tap on DeepSeek', async () => {
    keyProviderIds.value = ['deepseek']
    voiceSettings.value.noticeAckProviders = ['deepseek']
    consentState.value = null
    isVoiceTransferGranted.value = false

    const { voice } = await mountVoiceInput()

    expect(mocks.loadConsent).toHaveBeenCalled()

    mocks.loadConsent.mockClear()

    await voice.start()
    await flushPromises()

    expect(mocks.loadConsent).toHaveBeenCalledTimes(1)
    expect(mocks.startCapture).not.toHaveBeenCalled()
    expect(mocks.openTransferModal).toHaveBeenCalledWith({
      providerId: 'deepseek',
      context: 'voice',
    })
  })

  it('records to DeepSeek once the voice consent exists', async () => {
    keyProviderIds.value = ['deepseek']
    voiceSettings.value.noticeAckProviders = ['deepseek']

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(mocks.openTransferModal).not.toHaveBeenCalled()
    expect(voice.status.value).toBe('recording')
  })

  it('opens the consent dialog when the server refuses a recording',
    async () => {
      const refusal = Object.assign(new Error('Consent required'), {
        status: 403,
        statusCode: 403,
        code: 'TRANSFER_CONSENT_REQUIRED',
        data: { provider: 'deepseek', purpose: 'voice' },
      })

      mocks.fetch.mockRejectedValueOnce(refusal)

      const { voice } = await mountVoiceInput()

      await voice.start()
      speakPhrase()
      await flushPromises()
      await flushPromises()

      expect(mocks.handleConsentError).toHaveBeenCalledWith(refusal)
      expect(mocks.errorMessage).not.toHaveBeenCalled()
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

  it('stops after 8 seconds without voice', async () => {
    const { voice } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 8.1)
    await flushPromises()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({
      kind: 'interrupted',
      reason: 'silence',
    })
    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      silenceNoticeSeen: true,
    })
  })

  it('shows the silence notice only once', async () => {
    voiceSettings.value.silenceNoticeSeen = true

    const { voice } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 8.1)
    await flushPromises()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toBeNull()
    expect(mocks.setVoiceInput).not.toHaveBeenCalledWith({
      silenceNoticeSeen: true,
    })
  })

  it('stops after 10 seconds of noise that brings no text', async () => {
    mocks.fetch.mockResolvedValue(transcription(''))

    const { voice } = await mountVoiceInput()

    await voice.start()

    for (let index = 0; index < 4; index += 1) {
      speakPhrase()
      await flushPromises()
    }

    frames(0.001, 0.5)
    await flushPromises()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({
      kind: 'interrupted',
      reason: 'silence',
    })
    mocks.fetch.mockReset()
    useComposerVoiceInput().clear()
  })

  it('keeps recording through a breath in a long first phrase', async () => {
    const { voice } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 3)
    frames(0.1, 7.2)
    frames(0.001, 0.35)
    frames(0.1, 1)
    await flushPromises()

    expect(voice.status.value).toBe('recording')
    expect(voice.notice.value).toBeNull()

    await voice.stop()
    mocks.fetch.mockReset()
    useComposerVoiceInput().clear()
  })

  it('keeps recording when an empty result arrives during speech', async () => {
    let resolveEmpty: ((value: unknown) => void) | null = null

    mocks.fetch.mockImplementationOnce(() => {
      return new Promise((resolve) => {
        resolveEmpty = resolve
      })
    })

    const { voice } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 7)
    frames(0.1, 1.2)
    frames(0.001, 0.9)
    frames(0.1, 1.5)
    resolveEmpty?.(transcription(''))
    await flushPromises()

    expect(voice.status.value).toBe('recording')

    await voice.stop()
    mocks.fetch.mockReset()
    useComposerVoiceInput().clear()
  })

  it('drops a phrase that answers after the finalize wait', async () => {
    vi.useFakeTimers()

    let resolveLate: ((value: unknown) => void) | null = null

    mocks.fetch.mockImplementationOnce(() => {
      return new Promise((resolve) => {
        resolveLate = resolve
      })
    })

    const { voice, textarea } = await mountVoiceInput()

    await voice.start()
    frames(0.001, 0.6)
    frames(0.1, 1.2)

    const stopping = voice.stop()

    await vi.advanceTimersByTimeAsync(30_000)
    await stopping

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({
      kind: 'interrupted',
      reason: 'slow',
    })

    resolveLate?.(transcription('Too late'))
    await vi.advanceTimersByTimeAsync(0)

    expect(textarea.value).toBe('')
    expect(useComposerVoiceInput().take()).toBeUndefined()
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

  it('asks to choose a model when the route answers voice-input-no-model',
    async () => {
      mocks.fetch.mockRejectedValueOnce(Object.assign(new Error('No model'), {
        status: 422,
        statusCode: 422,
        data: { code: 'voice-input-no-model' },
      }))

      const { voice } = await mountVoiceInput()

      await voice.start()
      speakPhrase()
      await flushPromises()
      await flushPromises()

      expect(voice.status.value).toBe('idle')
      expect(voice.notice.value?.kind).toBe('choose-model')
    })

  it('asks to choose a model with several keys and nothing saved', async () => {
    keyProviderIds.value = ['openai', 'google']

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toEqual({
      kind: 'choose-model',
      reason: 'several',
    })
    expect(mocks.startCapture).not.toHaveBeenCalled()
  })

  it('asks to choose under the gateway with only a gateway key', async () => {
    keyProviderIds.value = ['openrouter']

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toEqual({
      kind: 'choose-model',
      reason: 'gateway',
    })
  })

  it('never switches a saved model without its key to another', async () => {
    keyProviderIds.value = ['google']
    voiceSettings.value.model = 'gpt-transcribe'

    const { voice } = await mountVoiceInput()

    await voice.start()

    expect(voice.notice.value).toEqual({
      kind: 'choose-model',
      reason: 'unavailable',
      modelName: 'GPT Transcribe',
      missingKeyRoute: 'openai',
    })
    expect(mocks.startCapture).not.toHaveBeenCalled()
  })

  it('stops and points to API Keys when the key has expired', async () => {
    mocks.fetch.mockRejectedValueOnce(Object.assign(new Error('Failed Dependency'), {
      status: 424,
      statusCode: 424,
      code: 'voice-input-key-expired',
      fix: 'Create a new key and replace the old one on the API Keys page.',
    }))

    const { voice } = await mountVoiceInput()

    await voice.start()
    speakPhrase()
    await flushPromises()
    await flushPromises()

    expect(voice.status.value).toBe('idle')
    expect(voice.notice.value).toEqual({
      kind: 'key-problem',
      provider: 'openai',
      message: 'Your OpenAI key has expired',
      fix: 'Create a new key and replace the old one on the API Keys page.',
    })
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
    it('lets a tap type its space at once and records nothing', async () => {
      vi.useFakeTimers()

      const { voice, textarea, insertText } = await mountVoiceInput('Hi')
      const keydown = keyboard('keydown')

      expect(voice.onTextareaKeydown(keydown)).toBe(false)
      expect(keydown.defaultPrevented).toBe(false)

      typeSpace(textarea)
      window.dispatchEvent(keyboard('keyup'))
      await vi.advanceTimersByTimeAsync(400)

      expect(textarea.value).toBe('Hi ')
      expect(insertText).not.toHaveBeenCalled()
      expect(mocks.startCapture).not.toHaveBeenCalled()
    })

    it('records while Space is held, removes its space and swallows repeats', async () => {
      vi.useFakeTimers()

      const { voice, textarea } = await mountVoiceInput('Hi.')

      voice.onTextareaKeydown(keyboard('keydown'))
      typeSpace(textarea)

      const repeat = keyboard('keydown', { repeat: true })

      expect(voice.onTextareaKeydown(repeat)).toBe(true)
      expect(repeat.defaultPrevented).toBe(true)

      await vi.advanceTimersByTimeAsync(350)

      expect(voice.status.value).toBe('recording')
      expect(textarea.value).toBe('Hi.')

      const lateRepeat = keyboard('keydown', { repeat: true })

      expect(voice.onTextareaKeydown(lateRepeat)).toBe(true)
      expect(lateRepeat.defaultPrevented).toBe(true)

      window.dispatchEvent(keyboard('keyup'))
      await vi.advanceTimersByTimeAsync(0)

      expect(voice.status.value).toBe('idle')
    })

    it('keeps the space when another key follows before the hold', async () => {
      vi.useFakeTimers()

      const { voice, textarea } = await mountVoiceInput('Hi')

      voice.onTextareaKeydown(keyboard('keydown'))
      typeSpace(textarea)

      expect(voice.onTextareaKeydown(keyboard('keydown', {
        key: 'a',
      }))).toBe(false)

      await vi.advanceTimersByTimeAsync(400)

      expect(textarea.value).toBe('Hi ')
      expect(mocks.startCapture).not.toHaveBeenCalled()
    })

    it('keeps the text when it changed before the hold', async () => {
      vi.useFakeTimers()

      const { voice, textarea, insertText } = await mountVoiceInput('Hi')

      voice.onTextareaKeydown(keyboard('keydown'))
      textarea.value = 'Hi there'
      await vi.advanceTimersByTimeAsync(350)

      expect(textarea.value).toBe('Hi there')
      expect(insertText).not.toHaveBeenCalled()
    })

    it('swallows a held Space during a recording started by the button', async () => {
      const { voice } = await mountVoiceInput()

      await voice.start()

      const repeat = keyboard('keydown', { repeat: true })

      expect(voice.onTextareaKeydown(repeat)).toBe(true)
      expect(repeat.defaultPrevented).toBe(true)
      expect(voice.onTextareaKeydown(keyboard('keydown'))).toBe(false)
      await voice.cancel()
    })

    it('ignores Space with a modifier or with a selection', async () => {
      const { voice, textarea } = await mountVoiceInput('word')

      expect(voice.onTextareaKeydown(keyboard('keydown', {
        shiftKey: true,
      }))).toBe(false)

      textarea.setSelectionRange(0, 4)

      voice.onTextareaKeydown(keyboard('keydown'))

      expect(mocks.startCapture).not.toHaveBeenCalled()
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
