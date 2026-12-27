import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref, shallowRef } from 'vue'
import { resolveVoiceChatSettings } from '#shared/utils/voice-chat'
import { useVoiceCall } from '~/composables/voice-call'
import type {
  VoiceCallChat,
  VoiceCallNotice,
  VoiceCallReply,
} from '~/types/voice-call'
import { DeviceVoiceMissingError } from '~/utils/voice-chat/chained'
import { VoiceTransportError } from '~/utils/voice-chat/transport'
import type {
  VoiceTransportEvent,
  VoiceExchange,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'

const mocks = vi.hoisted(() => ({
  options: null as unknown,
  speak: vi.fn(),
  setMuted: vi.fn(),
  openMicrophone: vi.fn(),
  heldWakeLocks: 0,
  setVoiceChat: vi.fn(async () => true),
  fetch: vi.fn(),
  stopSpeaking: vi.fn(),
  unlockDevice: vi.fn(),
}))

const chained = {
  id: 'dictation-read-aloud',
  isOffered: ref<boolean>(false),
  hasVoiceKey: ref<boolean>(true),
  isDeviceVoice: ref<boolean>(false),
  dictationModel: ref({ route: 'deepseek' }),
  speechModel: ref({ route: 'xai' }),
  isAccepted: ref<boolean>(true),
  hasConsents: ref<boolean>(true),
  speech: ref<string>('xAI'),
  getSetupNotice: vi.fn<() => VoiceCallNotice | null>(() => null),
  getFirstUseNotice: (): VoiceCallNotice => ({
    kind: 'first-use-chained',
    dictation: 'DeepSeek',
    speech: chained.speech.value,
    dataNote: '',
  }),
  isAcknowledged: () => chained.isAccepted.value,
  acknowledge: vi.fn(async () => {}),
  hasTransferConsents: () => chained.hasConsents.value,
  requestTransferConsents: vi.fn(async () => true),
  createServices: vi.fn(),
}

const settings = ref(resolveVoiceChatSettings({
  noticeAckProviders: ['openai'],
}))
const keyProviders = ref<string[]>(['openai'])

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useChainedVoiceChat', () => () => chained)
mockNuxtImport('useFeature', () => {
  return () => computed(() => ({ enabled: true, active: true, variant: null }))
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceChat: computed(() => settings.value),
    setVoiceChat: mocks.setVoiceChat,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({ savedKeyProviderIds: computed(() => keyProviders.value) })
})
mockNuxtImport('useLegalConsent', () => {
  return () => ({ handleConsentError: async () => false })
})
mockNuxtImport('useWakeLock', () => {
  return () => {
    let isHeld = false

    return {
      acquire: async () => {
        mocks.heldWakeLocks += isHeld ? 0 : 1
        isHeld = true
      },
      release: async () => {
        mocks.heldWakeLocks -= isHeld ? 1 : 0
        isHeld = false
      },
    }
  }
})

vi.mock('~/utils/voice-input/capture', async importActual => ({
  ...await importActual<typeof import('~/utils/voice-input/capture')>(),
  openVoiceMicrophone: mocks.openMicrophone,
  releaseVoiceAudioSession: () => {},
}))
vi.mock('~/utils/voice-chat/level-meter', () => ({
  createLevelMeter: () => ({
    read: () => ({ level: 0, voice: false }),
    stop: () => {},
  }),
}))
vi.mock('~/utils/voice-chat/heard-sound', () => ({
  playHeardSound: () => {},
}))
vi.mock('~/utils/read-aloud/device-voice', async importActual => ({
  ...await importActual<typeof import('~/utils/read-aloud/device-voice')>(),
  unlockDeviceVoice: mocks.unlockDevice,
}))
vi.mock('~/utils/voice-chat/chained', async importActual => ({
  ...await importActual<typeof import('~/utils/voice-chat/chained')>(),
  createChainedVoiceTransport: (options: VoiceTransportOptions) => {
    mocks.options = options

    return {
      connect: async (exchange: VoiceExchange) => {
        await exchange({ type: 'chained' })
        options.onEvent({ type: 'ready' })
      },
      speak: mocks.speak,
      announce: mocks.speak,
      fill: () => {},
      dropSpeech: () => {},
      stopSpeaking: mocks.stopSpeaking,
      inform: () => {},
      setMuted: mocks.setMuted,
      close: async () => options.onEvent({ type: 'closed', isLost: false }),
    }
  },
}))
vi.mock('~/utils/voice-chat/openai-live', () => ({
  createOpenAiLiveTransport: (options: VoiceTransportOptions) => {
    mocks.options = options

    let isClosed = false

    return {
      connect: async (exchange: VoiceExchange) => {
        await exchange({ type: 'webrtc', sdp: 'v=0\r\noffer' })

        if (isClosed) {
          throw new VoiceTransportError('closed')
        }

        options.onEvent({ type: 'ready' })
      },
      speak: mocks.speak,
      announce: mocks.speak,
      fill: () => {},
      dropSpeech: () => {},
      inform: () => {},
      setMuted: mocks.setMuted,
      close: async () => {
        isClosed = true

        if (closeDelayMs) {
          await new Promise(resolve => setTimeout(resolve, closeDelayMs))
        }

        options.onEvent({ type: 'closed', isLost: false })
      },
    }
  },
}))

const requests: { url: string, body: any }[] = []
const LIVE_PRICE = {
  unit: 'minute',
  activePerMinute: 0.05,
  standbyPerMinute: 0.02,
  minimumActiveSeconds: 15,
}

let startedPrice: typeof LIVE_PRICE | null = LIVE_PRICE
let turnsStatus = 200
let turnsDelayMs = 0
let startDelayMs = 0
let closeDelayMs = 0

function emit(event: VoiceTransportEvent): void {
  (mocks.options as VoiceTransportOptions).onEvent(event)
}

function say(text: string, startMs: number): void {
  emit({
    type: 'user-text',
    delta: { text, startMs, endMs: startMs + 500 },
  })
}

async function askQuestion(text: string, startMs: number): Promise<void> {
  say(text, startMs)
  emit({ type: 'question', id: `q-${startMs}`, offsetMs: startMs + 600 })
  await vi.advanceTimersByTimeAsync(300)
}

function createChat(slug: string | null, overrides: object = {}) {
  const reply = shallowRef<VoiceCallReply>({ phase: 'done', text: '' })
  const chat = {
    slug,
    reply: slug ? computed(() => reply.value) : null,
    lastUserMessageId: () => 'message-1',
    ask: vi.fn<VoiceCallChat['ask']>(async () => {}),
    stop: vi.fn(),
    showTurns: vi.fn(async () => {}),
    ...overrides,
  } satisfies VoiceCallChat

  return { chat, reply }
}

async function mountCall() {
  let call!: ReturnType<typeof useVoiceCall>
  const wrapper = await mountSuspended(defineComponent({
    setup() {
      call = useVoiceCall()

      return () => h('div')
    },
  }))

  return { call, wrapper }
}

describe('useVoiceCall', () => {
  beforeAll(async () => {
    await mountCall()
  })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    requests.length = 0
    turnsStatus = 200
    turnsDelayMs = 0
    startDelayMs = 0
    closeDelayMs = 0
    chained.isOffered.value = false
    chained.isDeviceVoice.value = false
    chained.isAccepted.value = true
    chained.hasConsents.value = true
    chained.speech.value = 'xAI'
    chained.getSetupNotice.mockReturnValue(null)
    keyProviders.value = ['openai']
    settings.value = resolveVoiceChatSettings({
      noticeAckProviders: ['openai'],
    })
    mocks.openMicrophone.mockResolvedValue({
      getTracks: () => [],
      getAudioTracks: () => [],
    })
    vi.stubGlobal('RTCPeerConnection', vi.fn())
    vi.stubGlobal('AudioContext', class {
      resume = async () => {}
      close = async () => {}
    })
    vi.stubGlobal('isSecureContext', true)
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
      mediaDevices: { getUserMedia: () => {} },
    }))
    mocks.fetch.mockImplementation(async (url: string, options: any) => {
      requests.push({ url, body: options.body })

      if (url.endsWith('/calls') && startDelayMs) {
        await new Promise(resolve => setTimeout(resolve, startDelayMs))
      }

      if (url.endsWith('/turns') && turnsDelayMs) {
        await new Promise(resolve => setTimeout(resolve, turnsDelayMs))
      }

      if (url.endsWith('/turns') && turnsStatus !== 200) {
        throw Object.assign(new Error('Conflict'), {
          statusCode: turnsStatus,
          status: turnsStatus,
          data: { status: turnsStatus },
        })
      }

      return url.endsWith('/calls')
        ? {
          call: { id: 'call-1', voiceName: 'Gleam' },
          transport: { type: 'webrtc', sdp: 'v=0' },
          price: startedPrice,
          limits: { maxCallSeconds: 1_800, maxStandbySeconds: 300 },
        }
        : url.endsWith('/end') ? { chatCost: 0.07 } : {}
    })
  })

  afterEach(async () => {
    const { call } = await mountCall()

    await call.end()
    await vi.advanceTimersByTimeAsync(120_000)
    call.notice.value = null
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('asks before the first call, and starts nothing without a key',
    async () => {
      const { call } = await mountCall()

      call.bindChat(createChat('CHAT').chat)
      settings.value = resolveVoiceChatSettings(null)
      await call.start()

      expect(call.notice.value).toEqual({
        kind: 'first-use',
        recipients: 'OpenAI',
        keyProviderId: 'openai',
      })

      keyProviders.value = []
      await call.start(true)

      expect(call.notice.value).toMatchObject({ kind: 'no-key', model: null })

      keyProviders.value = ['vercel-gateway']
      await call.start(true)

      expect(call.notice.value).toEqual({
        kind: 'pick-model',
        modelName: 'GPT-Live 1.2',
        providerName: 'Vercel AI Gateway',
      })
      expect(mocks.openMicrophone).not.toHaveBeenCalled()
      expect(requests).toEqual([])

      keyProviders.value = ['openai']
      await call.start(true)

      expect(call.notice.value).toMatchObject({ kind: 'first-use' })
      expect(mocks.openMicrophone).not.toHaveBeenCalled()

      await call.start(true)

      expect(mocks.setVoiceChat)
        .toHaveBeenCalledWith({ noticeAckProviders: ['openai'] })
      expect(call.status.value).toBe('listening')
    })

  it('sends the question to the chat and speaks its reply', async () => {
    const { call } = await mountCall()
    const { chat, reply } = createChat('CHAT')

    call.bindChat(chat)
    await call.start()
    chat.ask.mockImplementation(async () => {
      reply.value = { phase: 'running', text: '' }
    })
    await askQuestion('What is new today?', 1_000)

    expect(chat.ask).toHaveBeenCalledWith('What is new today?', 'call-1')

    reply.value = { phase: 'running', text: 'First part.\n\nSecond' }
    await vi.advanceTimersByTimeAsync(10)
    reply.value = { phase: 'done', text: 'First part.\n\nSecond part.' }
    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.speak.mock.calls.map(([, text]) => text).join(' '))
      .toBe('First part. Second part.')
  })

  it('goes on in the chat that its first question creates', async () => {
    const { call } = await mountCall()
    const created = createChat('CREATED')
    const { chat } = createChat(null)
    const unbind = call.bindChat(chat)

    created.reply.value = { phase: 'running', text: '' }
    chat.ask.mockImplementation(async (_question, _callId, onChatCreated) => {
      onChatCreated?.('CREATED')
      unbind()
      setTimeout(() => call.bindChat(created.chat), 4_000)
    })
    await call.start()
    await askQuestion('Who are you exactly?', 1_000)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(call.isActive.value).toBe(true)
    expect(call.getCallIdOfMessage('message-1')).toBe('call-1')
    expect(call.getCallIdOfMessage('message-2')).toBeNull()

    created.reply.value = { phase: 'done', text: 'A chat app.' }
    await vi.advanceTimersByTimeAsync(500)

    expect(mocks.speak).toHaveBeenCalledWith(expect.any(String), 'A chat app.')
  })

  it.each([
    ['the user ends it', true],
    ['the page is left', false],
  ])('starts nothing when %s before the microphone opens',
    async (_name, isEndedByUser) => {
      const { call } = await mountCall()
      const { call: callOfPage } = await mountCall()
      const unbind = callOfPage.bindChat(createChat('CHAT').chat)
      const stopTrack = vi.fn()
      let openMicrophone!: (stream: object) => void

      mocks.openMicrophone.mockReturnValue(new Promise((resolve) => {
        openMicrophone = resolve
      }))

      const starting = call.start()

      expect(call.isActive.value).toBe(true)
      expect(mocks.heldWakeLocks).toBe(1)

      if (isEndedByUser) {
        call.end()
      } else {
        unbind()
      }

      expect(call.isActive.value).toBe(false)

      openMicrophone({
        getTracks: () => [{ stop: stopTrack }],
        getAudioTracks: () => [],
      })
      await starting

      expect(stopTrack).toHaveBeenCalledOnce()
      expect(mocks.heldWakeLocks).toBe(0)
      expect(requests).toEqual([])
      expect(call.status.value).toBe('idle')
      expect(call.notice.value).toBeNull()
    },
  )

  it('hangs up a call that was ended before the server answered', async () => {
    const { call } = await mountCall()

    call.bindChat(createChat('CHAT').chat)
    startDelayMs = 1_000

    const starting = call.start()

    await vi.advanceTimersByTimeAsync(200)
    await call.end()

    expect(requests.map(request => request.url))
      .toEqual(['/api/v1/voice-chat/calls'])

    await vi.advanceTimersByTimeAsync(1_000)
    await starting

    expect(requests.at(-1)).toEqual({
      url: '/api/v1/voice-chat/calls/call-1/end',
      body: { activeSeconds: 0, standbySeconds: 0, reason: 'hangup' },
    })
    expect(call.isActive.value).toBe(false)
    expect(call.notice.value).toBeNull()
  })

  it('ends when another chat or page opens', async () => {
    const { call } = await mountCall()
    const unbind = call.bindChat(createChat('CHAT').chat)

    await call.start()
    unbind()
    await vi.advanceTimersByTimeAsync(3_000)

    expect(call.isActive.value).toBe(false)
    expect(requests.at(-1)).toEqual({
      url: '/api/v1/voice-chat/calls/call-1/end',
      body: { activeSeconds: 0, standbySeconds: 0, reason: 'page-closed' },
    })
  })

  it('knows what the calls of the chat cost after a call', async () => {
    const { call } = await mountCall()
    const onContextChanged = vi.fn()
    const unhook = useNuxtApp()
      .hook('chat:context-changed', onContextChanged)

    call.bindChat(createChat('PAID').chat)
    await call.start()

    expect(call.getChatCost('PAID', 0.02)).toBe(0.02)

    await call.end()
    await vi.advanceTimersByTimeAsync(3_000)

    expect(call.getChatCost('PAID', 0.02)).toBe(0.07)
    expect(call.getChatCost('OTHER', 0.02)).toBe(0.02)
    expect(onContextChanged).toHaveBeenCalledOnce()
    unhook()
  })

  it('keeps its own chat when another chat opens during the call', async () => {
    const { call } = await mountCall()
    const own = createChat('OWN').chat
    const other = createChat('OTHER').chat
    const unbind = call.bindChat(own)

    await call.start()
    say('Hello!', 1_000)
    emit({
      type: 'voice-text',
      delta: { text: 'Hi there.', startMs: 1_800, endMs: 2_200 },
    })
    closeDelayMs = 500
    unbind()
    call.bindChat(other)
    await askQuestion('What is in this chat?', 3_000)
    await vi.advanceTimersByTimeAsync(5_000)

    const saves = requests.filter(request => request.url.endsWith('/turns'))

    expect(call.isActive.value).toBe(false)
    expect(other.ask).not.toHaveBeenCalled()
    expect(other.showTurns).not.toHaveBeenCalled()
    expect(saves.map(request => request.body.chatSlug)).toEqual(['OWN'])
    expect(call.getChatCost('OWN', 0)).toBe(0.07)
    expect(call.getChatCost('OTHER', 0)).toBe(0)
  })

  it('leaves another chat alone when the call had no chat yet', async () => {
    const { call } = await mountCall()
    const other = createChat('OTHER').chat
    const unbind = call.bindChat(createChat(null).chat)

    await call.start()
    say('Hello!', 1_000)
    emit({
      type: 'voice-text',
      delta: { text: 'Hi there.', startMs: 1_800, endMs: 2_200 },
    })
    closeDelayMs = 500
    unbind()
    call.bindChat(other)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(call.isActive.value).toBe(false)
    expect(requests.filter(request => request.url.endsWith('/turns')))
      .toEqual([])
    expect(call.getChatCost('OTHER', 0)).toBe(0)
  })

  it('ends when another chat opens while the first one is created', async () => {
    const { call } = await mountCall()
    const other = createChat('OTHER').chat
    const { chat } = createChat(null)
    const unbind = call.bindChat(chat)

    chat.ask.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 5_000))
    })
    await call.start()
    await askQuestion('Who are you exactly?', 1_000)
    closeDelayMs = 500
    unbind()
    call.bindChat(other)
    await vi.advanceTimersByTimeAsync(1_000)

    expect(call.isActive.value).toBe(false)
    expect(call.getCallIdOfMessage('message-1')).toBeNull()
  })

  it('sends refused small talk again after the call', async () => {
    const { call } = await mountCall()
    const { chat } = createChat('CHAT')

    call.bindChat(chat)
    await call.start()
    say('Hello!', 1_000)
    emit({
      type: 'voice-text',
      delta: { text: 'Hi there.', startMs: 1_800, endMs: 2_200 },
    })
    turnsStatus = 409
    await call.end()
    await vi.advanceTimersByTimeAsync(100)
    turnsStatus = 200
    await vi.advanceTimersByTimeAsync(3_000)

    const saves = requests.filter(request => request.url.endsWith('/turns'))

    expect(saves.length).toBeGreaterThan(1)
    expect(saves.at(-1)!.body).toEqual(saves[0]!.body)
    expect(chat.showTurns).toHaveBeenCalledOnce()
  })

  it('saves each small talk once when the call ends during a save', async () => {
    const { call } = await mountCall()
    const { chat } = createChat('CHAT')

    turnsDelayMs = 2_000
    call.bindChat(chat)
    await call.start()
    say('Hello!', 1_000)
    emit({
      type: 'voice-text',
      delta: { text: 'Hi there.', startMs: 1_800, endMs: 2_200 },
    })
    await vi.advanceTimersByTimeAsync(3_300)
    say('Bye!', 6_000)
    emit({
      type: 'voice-text',
      delta: { text: 'See you.', startMs: 6_800, endMs: 7_200 },
    })
    await call.end()
    await vi.advanceTimersByTimeAsync(10_000)

    const savedTexts = requests
      .filter(request => request.url.endsWith('/turns'))
      .map(request => request.body.turns.map((turn: any) => turn.userText))

    expect(savedTexts).toEqual([['Hello!'], ['Bye!']])
  })

  it('plays a blocked voice after the next tap', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
      .mockResolvedValue()
    const { call } = await mountCall()

    call.bindChat(createChat('CHAT').chat)
    await call.start()
    emit({ type: 'error', code: 'playback-blocked' })

    expect(call.isSoundBlocked.value).toBe(true)

    window.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(0)

    expect(play).toHaveBeenCalledOnce()
    expect(call.isSoundBlocked.value).toBe(false)
  })

  it('stops speaking when the user stops the answer', async () => {
    const { call } = await mountCall()
    const { chat, reply } = createChat('CHAT')

    call.bindChat(chat)
    await call.start()
    chat.ask.mockImplementation(async () => {
      reply.value = { phase: 'running', text: '' }
    })
    await askQuestion('Tell me a long story', 1_000)
    call.stopAnswer()
    reply.value = { phase: 'done', text: 'Once upon a time.' }
    await vi.advanceTimersByTimeAsync(500)

    expect(chat.stop).toHaveBeenCalledOnce()
    expect(mocks.speak).not.toHaveBeenCalled()
    expect(call.status.value).toBe('listening')
  })

  it('plays and saves nothing after a stop until the user speaks', async () => {
    const { call } = await mountCall()
    const { chat, reply } = createChat('CHAT')

    call.bindChat(chat)
    await call.start()
    chat.ask.mockImplementation(async () => {
      reply.value = { phase: 'running', text: '' }
    })
    await askQuestion('Tell me a long story', 1_000)

    const speaker = (mocks.options as VoiceTransportOptions).speaker

    call.stopAnswer()
    emit({
      type: 'voice-text',
      delta: { text: 'Let me try again.', startMs: 3_000, endMs: 4_000 },
    })

    expect(speaker.muted).toBe(true)
    expect(call.status.value).toBe('listening')

    say('Thanks', 6_000)

    expect(speaker.muted).toBe(false)

    emit({
      type: 'voice-text',
      delta: { text: 'You are welcome.', startMs: 7_000, endMs: 8_000 },
    })

    expect(call.status.value).toBe('speaking')
  })

  describe('on dictation and read aloud', () => {
    beforeEach(() => {
      chained.isOffered.value = true
      keyProviders.value = ['deepseek', 'xai-tts']
      startedPrice = null
    })

    afterEach(() => {
      startedPrice = LIVE_PRICE
    })

    async function startCall() {
      const { call } = await mountCall()

      call.bindChat(createChat('CHAT').chat)
      await call.start()

      return call
    }

    it('starts without a key of a live voice model', async () => {
      const call = await startCall()

      expect(call.isChained.value).toBe(true)
      expect(call.hasVoiceChatKey.value).toBe(true)
      expect(call.status.value).toBe('listening')
      expect(requests[0]!.body).toMatchObject({
        model: 'dictation-read-aloud',
        transport: { type: 'chained' },
      })
      expect(mocks.unlockDevice).not.toHaveBeenCalled()
    })

    it('prefers a live voice model that has a key', async () => {
      keyProviders.value = ['openai', 'deepseek']

      const call = await startCall()

      expect(call.isChained.value).toBe(false)
      expect(requests[0]!.body.transport.type).toBe('webrtc')
    })

    it('accepts only the companies that the notice named', async () => {
      chained.isAccepted.value = false

      const call = await startCall()

      expect(call.notice.value).toEqual(chained.getFirstUseNotice())
      expect(mocks.openMicrophone).not.toHaveBeenCalled()

      chained.speech.value = 'OpenRouter and on to ElevenLabs'
      await call.start(true)

      expect(call.notice.value).toMatchObject({
        speech: 'OpenRouter and on to ElevenLabs',
      })
      expect(chained.acknowledge).not.toHaveBeenCalled()
      expect(mocks.openMicrophone).not.toHaveBeenCalled()

      await call.start(true)

      expect(chained.acknowledge).toHaveBeenCalledOnce()
      expect(call.status.value).toBe('listening')
    })

    it('opens the microphone inside the press', async () => {
      const { call } = await mountCall()

      chained.isDeviceVoice.value = true
      call.bindChat(createChat('CHAT').chat)

      const starting = call.start()

      expect(mocks.unlockDevice).toHaveBeenCalledOnce()
      expect(mocks.openMicrophone).toHaveBeenCalledOnce()
      await starting
    })

    it('starts nothing while something is missing', async () => {
      chained.getSetupNotice.mockReturnValue({ kind: 'pick-dictation' })

      const call = await startCall()

      expect(call.notice.value).toEqual({ kind: 'pick-dictation' })

      chained.getSetupNotice.mockReturnValue(null)
      chained.hasConsents.value = false
      await call.start()

      expect(chained.requestTransferConsents).toHaveBeenCalledOnce()
      expect(mocks.openMicrophone).not.toHaveBeenCalled()
    })

    it('adds up what each request cost', async () => {
      const call = await startCall()

      emit({ type: 'spent', cost: 0.01 })
      emit({ type: 'spent', cost: 0.02 })
      await vi.advanceTimersByTimeAsync(1_000)

      expect(call.cost.value).toBeCloseTo(0.03)
    })

    it('tells the transport to stop paying for silence', async () => {
      const call = await startCall()

      call.stopAnswer()

      expect(mocks.stopSpeaking).toHaveBeenCalledOnce()
    })

    it('ends the answer when the user says "stop"', async () => {
      await startCall()
      emit({ type: 'stop-asked' })

      expect(mocks.stopSpeaking).toHaveBeenCalledOnce()
    })

    it('says that another voice chat replaced this one', async () => {
      const call = await startCall()

      emit({
        type: 'failed',
        service: 'dictation',
        exception: Object.assign(new Error('Ended'), {
          status: 410,
          data: {
            status: 410,
            message: 'You started another voice chat',
            data: { code: 'voice-chat-call-replaced' },
          },
        }),
      })
      await vi.advanceTimersByTimeAsync(1_000)

      expect(call.isActive.value).toBe(false)
      expect(call.notice.value).toEqual({ kind: 'ended', reason: 'replaced' })
    })

    it.each([
      ['dictation', 'voice-input-no-credits', 'deepseek'],
      ['read-aloud', 'read-aloud-no-credits', 'xai'],
      ['read-aloud', 'read-aloud-failed', null],
    ] as const)('ends when %s is refused with %s',
      async (service, code, keyProvider) => {
        const call = await startCall()

        emit({
          type: 'failed',
          service,
          exception: Object.assign(new Error('Refused'), {
            status: 402,
            data: { status: 402, message: 'Refused', data: { code } },
          }),
        })
        await vi.advanceTimersByTimeAsync(1_000)

        expect(call.isActive.value).toBe(false)
        expect(call.notice.value).toMatchObject({
          kind: 'failed',
          keyProvider,
        })
      })

    it('names a language that the device cannot speak', async () => {
      const call = await startCall()

      emit({
        type: 'failed',
        service: 'read-aloud',
        exception: new DeviceVoiceMissingError(),
      })
      await vi.advanceTimersByTimeAsync(1_000)

      expect(call.notice.value).toEqual({ kind: 'no-device-voice' })
    })
  })
})
