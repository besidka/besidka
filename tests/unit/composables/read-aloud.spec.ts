import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref, shallowRef } from 'vue'
import {
  mergeReadAloudSettings,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import { useReadAloud } from '~/composables/read-aloud'

const mocks = vi.hoisted(() => ({
  fetchSpeech: vi.fn(),
  ensureSendConsent: vi.fn(async () => true),
  handleConsentError: vi.fn(async () => false),
  speak: vi.fn(),
  stopDevice: vi.fn(),
  deviceVoice: null as unknown,
}))

const settings = ref(resolveReadAloudSettings(null))
const keyProviders = ref<string[] | null>([])
const isRecording = shallowRef<boolean>(false)

mockNuxtImport('useFeature', () => {
  return () => computed(() => ({ enabled: true, active: true, variant: null }))
})
mockNuxtImport('useUserKeys', () => {
  return () => ({ savedKeyProviderIds: computed(() => keyProviders.value) })
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    readAloud: computed(() => settings.value),
    voiceInput: computed(() => ({ language: null })),
    setReadAloud: async (patch: object) => {
      settings.value = mergeReadAloudSettings(settings.value, patch)

      return true
    },
  })
})
mockNuxtImport('useLegalConsent', () => {
  return () => ({
    ensureSendConsent: mocks.ensureSendConsent,
    handleConsentError: mocks.handleConsentError,
  })
})
vi.mock('~/utils/read-aloud/request', () => ({
  fetchReadAloudSpeech: mocks.fetchSpeech,
}))
vi.mock('~/utils/read-aloud/device-voice', () => ({
  findDeviceVoice: () => mocks.deviceVoice,
  isDeviceVoiceSupported: () => true,
  speakWithDevice: mocks.speak,
  stopDeviceVoice: mocks.stopDevice,
  warmUpDeviceVoices: () => {},
}))

/** The composable keeps one player for the tab, so the fake is one too. */
const player = {
  src: '',
  ended: false,
  onended: null as (() => void) | null,
  onplay: null as (() => void) | null,
  onpause: null as (() => void) | null,
  onerror: null as (() => void) | null,
  play: vi.fn(async () => {
    player.onplay?.()
  }),
  pause: vi.fn(() => {
    player.onpause?.()
  }),
}

let messageNumber = 0

function createRequest(text = 'First part. Second part.') {
  messageNumber += 1

  return {
    chatSlug: 'chat',
    messageId: `message-${messageNumber}`,
    parts: [{ type: 'text', text }],
  }
}

function createSound(pieces: number, cost = 0.01) {
  return {
    url: `blob:${Math.random()}`,
    pieces,
    usage: {
      model: 'grok-tts',
      route: 'xai',
      characters: 10,
      seconds: 1,
      requests: 1,
      cost,
    },
  }
}

async function mountReading() {
  let reading!: ReturnType<typeof useReadAloud>

  await mountSuspended(defineComponent({
    setup() {
      reading = useReadAloud()
      reading.bindMicrophone(computed(() => isRecording.value))

      return () => h('div')
    },
  }))

  return reading
}

function useXai(isAccepted = true) {
  keyProviders.value = ['xai']
  settings.value = resolveReadAloudSettings({
    noticeAckRecipients: isAccepted ? ['xai'] : [],
  })
}

function pickModel(model: string) {
  settings.value = mergeReadAloudSettings(settings.value, { model })
}

function acceptRecipient(recipientId: string) {
  settings.value = mergeReadAloudSettings(settings.value, {
    noticeAckRecipients: [recipientId],
  })
}

function listRequestedParts() {
  return mocks.fetchSpeech.mock.calls.map(([body]) => [body.model, body.piece])
}

const FOUR_PARTS = Array.from({ length: 4 }, (_value, index) => {
  return `Part ${index} ${'goes on '.repeat(60)}to its end.`
}).join(' ')

let reading: ReturnType<typeof useReadAloud>

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.deviceVoice = { name: 'Samantha' }
  mocks.fetchSpeech.mockResolvedValue(createSound(1))
  settings.value = resolveReadAloudSettings(null)
  keyProviders.value = []
  isRecording.value = false
  vi.stubGlobal('Audio', function () {
    return player
  })
  vi.stubGlobal('MediaMetadata', vi.fn())
  URL.revokeObjectURL = vi.fn()
  reading = await mountReading()
})

afterEach(() => {
  reading.stop()
  reading.dismissNotice()
  vi.unstubAllGlobals()
})

describe('useReadAloud', () => {
  it('waits for the saved keys, so a paid reader is not missed', () => {
    keyProviders.value = null

    expect(reading.isAvailable.value).toBe(false)
  })

  it('reads with the device without a key and sends nothing', async () => {
    await reading.start(createRequest())

    expect(mocks.speak).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'First part. Second part.' }),
    )
    expect(mocks.fetchSpeech).not.toHaveBeenCalled()

    mocks.speak.mock.calls[0]![0].onStart()

    expect(reading.status.value).toBe('playing')

    mocks.speak.mock.calls[0]![0].onEnd()

    expect(reading.isActive.value).toBe(false)
  })

  it('says when the device has no voice for the language', async () => {
    mocks.deviceVoice = null

    await reading.start(createRequest())

    expect(reading.notice.value).toEqual({ kind: 'no-device-voice' })
  })

  it('asks before the text goes to a provider the first time', async () => {
    useXai(false)

    await reading.start(createRequest())

    expect(reading.notice.value).toMatchObject({
      kind: 'first-use', recipients: 'xAI',
    })
    expect(mocks.fetchSpeech).not.toHaveBeenCalled()

    await reading.acknowledge()
    await flushPromises()

    expect(settings.value.noticeAckRecipients).toEqual(['xai'])
    expect(mocks.fetchSpeech).toHaveBeenCalledOnce()
    expect(reading.status.value).toBe('playing')
  })

  it('accepts only the company that the notice named', async () => {
    useXai(false)
    keyProviders.value = ['xai', 'openrouter']

    await reading.start(createRequest())
    pickModel('openrouter:elevenlabs/eleven-v4-turbo')
    await reading.acknowledge()

    expect(settings.value.noticeAckRecipients).toEqual([])
    expect(mocks.fetchSpeech).not.toHaveBeenCalled()
    expect(reading.notice.value).toMatchObject({
      kind: 'first-use',
      recipients: 'OpenRouter and on to ElevenLabs',
    })

    await reading.acknowledge()
    await flushPromises()

    expect(settings.value.noticeAckRecipients)
      .toEqual(['openrouter:elevenlabs'])
    expect(mocks.fetchSpeech).toHaveBeenCalledOnce()

    pickModel('openrouter:google/gemini-3.8-flash-lite-tts')
    await reading.start(createRequest())

    expect(reading.notice.value).toMatchObject({
      recipients: 'OpenRouter and on to Google',
    })
    expect(mocks.fetchSpeech).toHaveBeenCalledOnce()
  })

  it('goes on with another model that is picked while it reads', async () => {
    useXai()
    keyProviders.value = ['xai', 'google']
    pickModel('grok-tts')
    acceptRecipient('google')
    mocks.fetchSpeech.mockImplementation(async () => createSound(4))

    await reading.start(createRequest(FOUR_PARTS))
    await flushPromises()
    pickModel('gemini-3.8-flash-lite-tts')
    player.onended!()
    await flushPromises()

    expect(listRequestedParts()).toEqual([['grok-tts', 0], ['grok-tts', 1]])

    player.onended!()
    await flushPromises()

    expect(listRequestedParts().slice(2)).toEqual([
      ['gemini-3.8-flash-lite-tts', 2],
      ['gemini-3.8-flash-lite-tts', 3],
    ])
    expect(reading.piece.value).toBe(2)
    expect(reading.notice.value).toBeNull()
  })

  it('goes on from the same part after the notice of another model',
    async () => {
      useXai()
      keyProviders.value = ['xai', 'google']
      pickModel('grok-tts')
      mocks.fetchSpeech.mockImplementation(async () => createSound(4))

      await reading.start(createRequest(FOUR_PARTS))
      await flushPromises()
      pickModel('gemini-3.8-flash-lite-tts')
      player.onended!()
      await flushPromises()
      player.onended!()
      await flushPromises()

      expect(reading.isActive.value).toBe(false)
      expect(reading.notice.value).toMatchObject({ recipients: 'Google' })

      await reading.acknowledge()
      await flushPromises()

      expect(listRequestedParts()[2]).toEqual(['gemini-3.8-flash-lite-tts', 2])
      expect(reading.piece.value).toBe(2)
    })

  it('restarts a part that the server refused for the old model', async () => {
    useXai()
    keyProviders.value = ['xai', 'google']
    pickModel('grok-tts')
    acceptRecipient('google')
    mocks.fetchSpeech.mockImplementationOnce(async () => {
      pickModel('gemini-3.8-flash-lite-tts')

      throw Object.assign(new Error('x'), { status: 409 })
    })

    await reading.start(createRequest())
    await flushPromises()

    expect(listRequestedParts())
      .toEqual([['grok-tts', 0], ['gemini-3.8-flash-lite-tts', 0]])
    expect(reading.status.value).toBe('playing')
  })

  it('never reads while the microphone is on', async () => {
    useXai()
    isRecording.value = true
    await reading.start(createRequest())

    expect(mocks.fetchSpeech).not.toHaveBeenCalled()
    expect(reading.notice.value).toEqual({ kind: 'microphone-on' })

    isRecording.value = false
    await flushPromises()

    expect(reading.notice.value).toBeNull()

    await reading.start(createRequest())
    await flushPromises()

    expect(reading.isActive.value).toBe(true)

    isRecording.value = true
    await flushPromises()

    expect(reading.isActive.value).toBe(false)
  })

  it('does not start when recording begins during the consent', async () => {
    useXai()
    mocks.ensureSendConsent.mockImplementationOnce(async () => {
      isRecording.value = true

      return true
    })
    keyProviders.value = ['deepseek']
    settings.value = resolveReadAloudSettings({
      model: 'deepseek-tts', noticeAckRecipients: ['deepseek'],
    })

    await reading.start(createRequest())

    expect(mocks.fetchSpeech).not.toHaveBeenCalled()
  })

  it('uses the device in place of the provider when asked', async () => {
    useXai(false)

    await reading.start(createRequest())
    reading.switchToDevice()

    expect(settings.value.model).toBe('device')
    expect(mocks.speak).toHaveBeenCalledOnce()
    expect(reading.notice.value).toBeNull()
  })

  it('asks for the key of a saved model and never uses another', async () => {
    useXai()
    settings.value = resolveReadAloudSettings({ model: 'deepseek-tts' })

    await reading.start(createRequest())

    expect(reading.notice.value).toMatchObject({
      kind: 'no-key', route: 'deepseek',
    })
    expect(mocks.fetchSpeech).not.toHaveBeenCalled()
  })

  it('loads one piece ahead and plays them in order', async () => {
    useXai()
    mocks.fetchSpeech.mockImplementation(async () => createSound(3))

    await reading.start(createRequest())
    await flushPromises()

    expect(mocks.fetchSpeech.mock.calls.map(([body]) => body.piece))
      .toEqual([0, 1])
    expect(reading.pieceCount.value).toBe(3)

    player.onended!()
    await flushPromises()

    expect(reading.piece.value).toBe(1)
    expect(mocks.fetchSpeech.mock.calls.map(([body]) => body.piece))
      .toEqual([0, 1, 2])
    expect(reading.cost.value).toBeCloseTo(0.03)

    player.onended!()
    await flushPromises()
    player.onended!()

    expect(reading.isActive.value).toBe(false)
  })

  it('reads the same reply again without a new request', async () => {
    useXai()

    const request = createRequest()

    await reading.start(request)
    await flushPromises()
    player.onended!()
    await reading.start(request)
    await flushPromises()

    expect(mocks.fetchSpeech).toHaveBeenCalledOnce()
    expect(reading.cost.value).toBe(0)
  })

  it('stops when the same reply is pressed again', async () => {
    useXai()

    const request = createRequest()

    await reading.start(request)
    await flushPromises()

    expect(reading.isReadingMessage(request.messageId)).toBe(true)

    await reading.start(request)

    expect(reading.isActive.value).toBe(false)
  })

  it('pauses and continues', async () => {
    useXai()
    await reading.start(createRequest())
    await flushPromises()

    reading.pause()
    expect(reading.status.value).toBe('paused')

    reading.resume()
    expect(reading.status.value).toBe('playing')
  })

  it('shows a failure and does not play a late sound', async () => {
    useXai()
    mocks.fetchSpeech.mockRejectedValue(Object.assign(new Error('x'), {
      status: 422,
      data: {
        message: 'xAI refused your key',
        data: { code: 'read-aloud-key-refused', fix: 'Check your key.' },
      },
    }))

    await reading.start(createRequest())
    await flushPromises()

    expect(reading.notice.value).toEqual({
      kind: 'failed',
      message: 'xAI refused your key',
      fix: 'Check your key.',
      keyRoute: 'xai',
    })
    expect(reading.isActive.value).toBe(false)
  })

  it('stays silent when it was stopped while the sound loads', async () => {
    useXai()

    let resolve!: (sound: object) => void

    mocks.fetchSpeech.mockReturnValue(new Promise((done) => {
      resolve = done
    }))
    await reading.start(createRequest())
    reading.stop()

    const { signal } = {
      signal: mocks.fetchSpeech.mock.calls[0]![1] as AbortSignal,
    }

    expect(signal.aborted).toBe(true)

    player.play.mockClear()
    resolve(createSound(1))
    await flushPromises()

    expect(player.play).not.toHaveBeenCalled()
    expect(reading.notice.value).toBeNull()
  })

  it('does not read when the transfer consent is refused', async () => {
    keyProviders.value = ['deepseek']
    settings.value = resolveReadAloudSettings({
      model: 'deepseek-tts', noticeAckRecipients: ['deepseek'],
    })
    mocks.ensureSendConsent.mockResolvedValueOnce(false)

    await reading.start(createRequest())

    expect(mocks.ensureSendConsent).toHaveBeenCalledWith('deepseek')
    expect(mocks.fetchSpeech).not.toHaveBeenCalled()
  })

  it('has nothing to read in a reply with only code', async () => {
    useXai()
    await reading.start(createRequest('```js\nrun()\n```'))

    expect(reading.notice.value).toEqual({ kind: 'nothing-to-read' })
  })

  it('adds the new cost to the message on the screen', async () => {
    useXai()

    const request = {
      ...createRequest(),
      saved: {
        'grok-tts': {
          route: 'xai' as const,
          characters: 1,
          seconds: 1,
          requests: 1,
          cost: 0.5,
        },
      },
    }

    await reading.start(request)
    await flushPromises()

    const [message] = reading.withReadAloudCosts([
      { id: request.messageId, metadata: { readAloud: request.saved } },
    ])

    expect(message!.metadata.readAloud['grok-tts'].cost).toBeCloseTo(0.51)
  })
})
