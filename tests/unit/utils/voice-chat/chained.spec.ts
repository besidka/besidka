import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSpeaker,
  FakeAudioContext,
  FakeWorkletNode,
  stubVoiceSocket,
} from '../../../setup/helpers/fake-voice-socket'
import type { DeviceSpeech } from '~/utils/read-aloud/device-voice'
import type { ChainedVoiceServices } from '~/utils/voice-chat/chained'
import {
  createChainedVoiceTransport,
  DeviceVoiceMissingError,
} from '~/utils/voice-chat/chained'
import { PCM_SAMPLE_RATE } from '~/utils/voice-chat/pcm'
import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'

const mocks = vi.hoisted(() => ({
  soundSeconds: 2,
  speak: vi.fn(),
  stopDevice: vi.fn(),
}))

vi.mock('~/utils/voice-chat/decode-speech', () => ({
  decodeSpeech: async () => {
    return new Float32Array(mocks.soundSeconds * PCM_SAMPLE_RATE).fill(0.5)
  },
}))
vi.mock('~/utils/read-aloud/device-voice', () => ({
  speakWithDevice: mocks.speak,
  stopDeviceVoice: mocks.stopDevice,
}))

const FRAME_SECONDS = 0.03
const FRAME_SAMPLES = 1_440
const VOICE_RMS = 0.1
const SILENCE_RMS = 0.001

/** The microphone and the clock go on together. */
async function hear(rms: number, seconds: number) {
  const { port } = FakeWorkletNode.last

  for (let index = 0; index < Math.round(seconds / FRAME_SECONDS); index++) {
    port.onmessage?.({
      data: { samples: new Float32Array(FRAME_SAMPLES).fill(rms), rms },
    })
    await vi.advanceTimersByTimeAsync(FRAME_SECONDS * 1_000)
  }
}

async function connected(overrides: Partial<ChainedVoiceServices> = {}) {
  const events: VoiceTransportEvent[] = []
  const context = new FakeAudioContext()
  const track = { enabled: true }
  const transcripts: string[] = []
  const services = {
    isDeviceVoice: false,
    transcribe: vi.fn(async () => {
      return { text: transcripts.shift() ?? '', cost: 0.001 }
    }),
    synthesize: vi.fn(async () => {
      return { file: new ArrayBuffer(8), cost: 0.01 }
    }),
    findDeviceVoice: vi.fn(() => ({ lang: 'en' }) as SpeechSynthesisVoice),
    getNotice: vi.fn((noticeId: string) => `Notice ${noticeId}.`),
    ...overrides,
  } satisfies ChainedVoiceServices
  const transport = createChainedVoiceTransport({
    microphone: {
      getAudioTracks: () => [track],
    } as unknown as MediaStream,
    speaker: createSpeaker() as unknown as HTMLAudioElement,
    audioContext: context as unknown as AudioContext,
    onEvent: event => events.push(event),
  }, services)
  const exchange = vi.fn(async () => ({ type: 'chained' as const }))

  await transport.connect(exchange)

  function list<Type extends VoiceTransportEvent['type']>(type: Type) {
    return events.filter((event) => {
      return event.type === type
    }) as Extract<VoiceTransportEvent, { type: Type }>[]
  }

  return {
    transport,
    services,
    events,
    context,
    track,
    exchange,
    list,
    /** The user says something, and it is written down. */
    async say(text: string, pauseSeconds = 1.5) {
      transcripts.push(text)
      await hear(VOICE_RMS, 0.8)
      await hear(SILENCE_RMS, pauseSeconds)
    },
    listSpoken() {
      return list('voice-text')
        .filter(event => event.delta.text)
        .map(event => event.delta.text)
    },
    listSynthesized() {
      return (services.synthesize.mock.calls as unknown as [string][])
        .map(([text]) => text)
    },
    lastQuestionId: () => list('question').at(-1)!.id,
  }
}

describe('voice chat on dictation and read aloud', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.soundSeconds = 2
    stubVoiceSocket()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('turns what the user says into one question', async () => {
    const { say, list, services, exchange, events } = await connected()

    expect(exchange).toHaveBeenCalledWith({ type: 'chained' })
    expect(events[0]).toEqual({ type: 'ready' })

    await hear(SILENCE_RMS, 3)

    expect(services.transcribe).not.toHaveBeenCalled()

    await say('What is new', 1)
    await say('in the app today?')

    expect(services.transcribe).toHaveBeenCalledTimes(2)
    expect(list('user-text').map(event => event.delta.text))
      .toEqual(['What is new in the app today?'])
    expect(list('question')).toHaveLength(1)
    expect(list('spent').map(event => event.cost)).toEqual([0.001, 0.001])
  })

  it('asks nothing when no words were heard', async () => {
    const { say, list } = await connected()

    await say('  ')

    expect(list('question')).toEqual([])
  })

  it('speaks the first sentence alone and joins the later ones', async () => {
    const { transport, say, listSynthesized, listSpoken, list, lastQuestionId }
      = await connected()

    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'One.')
    transport.speak(lastQuestionId(), 'Two.')
    transport.speak(lastQuestionId(), 'Three.')
    await hear(SILENCE_RMS, 6)

    expect(listSynthesized()).toEqual(['One.', 'Two. Three.'])
    expect(listSpoken()).toEqual(['One.', 'Two. Three.'])
    expect(list('spent').at(-1)).toEqual({ type: 'spent', cost: 0.01 })
  })

  it('keeps speaking while the next sound is made', async () => {
    const { transport, say, services, list, listSpoken, lastQuestionId }
      = await connected()

    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'One.')
    await hear(SILENCE_RMS, 0.2)

    expect(listSpoken()).toEqual(['One.'])

    services.synthesize.mockImplementationOnce(() => new Promise(() => {}))
    transport.speak(lastQuestionId(), 'Two.')
    await hear(SILENCE_RMS, 3)

    const heardAfterFirst = list('voice-text').length

    await hear(SILENCE_RMS, 2)

    expect(list('voice-text').length).toBeGreaterThan(heardAfterFirst)

    transport.stopSpeaking()

    const heardAfterStop = list('voice-text').length

    await hear(SILENCE_RMS, 2)

    expect(list('voice-text')).toHaveLength(heardAfterStop)
  })

  it('does not call the first sound speech before it is there', async () => {
    const { transport, say, services, list, lastQuestionId }
      = await connected()

    services.synthesize.mockImplementationOnce(() => new Promise(() => {}))
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'One.')
    await hear(SILENCE_RMS, 3)

    expect(list('voice-text')).toEqual([])
  })

  it('does not pay for sound far ahead of the voice', async () => {
    const { transport, say, listSynthesized, lastQuestionId }
      = await connected()

    mocks.soundSeconds = 30
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'A long part.')
    transport.speak(lastQuestionId(), 'The next part.')
    await hear(SILENCE_RMS, 3)

    expect(listSynthesized()).toEqual(['A long part.'])

    await vi.advanceTimersByTimeAsync(20_000)

    expect(listSynthesized()).toEqual(['A long part.', 'The next part.'])
  })

  it('stops for an interruption and drops the old answer', async () => {
    const { transport, say, listSynthesized, list, context, lastQuestionId }
      = await connected()

    mocks.soundSeconds = 20
    await say('Tell me about the app.')

    const firstId = lastQuestionId()

    transport.speak(firstId, 'The app is a chat for many models.')
    await hear(SILENCE_RMS, 1)
    await say('Wait, how much does it cost?')

    expect(context.getScheduledSeconds()).toBeLessThan(20)
    expect(list('question')).toHaveLength(2)

    transport.speak(firstId, 'A late part of the old answer.')
    await hear(SILENCE_RMS, 1)

    expect(listSynthesized()).toEqual(['The app is a chat for many models.'])

    transport.speak(lastQuestionId(), 'It is free.')
    await hear(SILENCE_RMS, 1)

    expect(listSynthesized().at(-1)).toBe('It is free.')
  })

  it.each([
    ['a single word', 'Okay.'],
    ['the voice of the app itself', 'The app is a chat for many'],
    ['a sound without words', ''],
  ])('goes on after %s', async (_name, transcript) => {
    const { transport, say, list, listSpoken, lastQuestionId }
      = await connected()

    mocks.soundSeconds = 6
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'The app is a chat for many models.')
    transport.speak(lastQuestionId(), 'You bring your own keys.')
    await hear(SILENCE_RMS, 1)
    await say(transcript)
    await hear(SILENCE_RMS, 12)

    expect(list('question')).toHaveLength(1)
    expect(listSpoken()).toEqual([
      'The app is a chat for many models.',
      'You bring your own keys.',
    ])
  })

  it.each([
    'Wait, how much is it?',
    '等一下，我想问意大利的首都是哪里？',
    'รอสักครู่ เมืองหลวงของอิตาลีคืออะไร',
  ])('hears an interruption in any script: %s', async (text) => {
    const { transport, say, list, lastQuestionId } = await connected()

    mocks.soundSeconds = 20
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'The app is a chat for many models.')
    await hear(SILENCE_RMS, 1)
    await say(text)

    expect(list('user-text').at(-1)!.delta.text).toBe(text)
  })

  it.each(['Stop.', 'Стоп!', '停'])('ends the answer after "%s"',
    async (text) => {
      const { transport, say, list, lastQuestionId } = await connected()

      mocks.soundSeconds = 20
      await say('Tell me about the app.')
      transport.speak(lastQuestionId(), 'The app is a chat for many models.')
      await hear(SILENCE_RMS, 1)
      await say(text)

      expect(list('stop-asked')).toHaveLength(1)
      expect(list('question')).toHaveLength(1)
    })

  it('takes a single word for a question once the reply is done', async () => {
    const { transport, say, list, lastQuestionId } = await connected()

    await say('Shall we go on?')
    transport.speak(lastQuestionId(), 'Do you want to?')
    await hear(SILENCE_RMS, 4)
    await say('Okay.')

    expect(list('question')).toHaveLength(1)

    transport.setReplyState!('done')
    await say('Yes.')

    expect(list('question')).toHaveLength(2)
  })

  describe('while the reply waits for a tap', () => {
    async function waiting() {
      const call = await connected()

      await call.say('Send the letter to my colleague.')
      call.transport.setReplyState!('approval')
      call.transport.announce(call.lastQuestionId(), '', 'approval')
      await hear(SILENCE_RMS, 4)

      expect(call.listSpoken()).toEqual(['Notice approval.'])

      return call
    }

    it.each(['Yes.', 'Yes, please go ahead.', '好的，请继续。'])(
      'says again where to look after "%s"',
      async (text) => {
        const { say, list, listSpoken, services } = await waiting()

        await say(text)
        await hear(SILENCE_RMS, 4)

        expect(list('question')).toHaveLength(1)
        expect(list('stop-asked')).toEqual([])
        expect(listSpoken()).toEqual(['Notice approval.', 'Notice approval.'])
        expect(services.synthesize).toHaveBeenCalledOnce()
      },
    )

    it('keeps the reply after a "stop", and speaks after the tap', async () => {
      const { transport, say, list, listSpoken, lastQuestionId }
        = await waiting()

      transport.announce(lastQuestionId(), '', 'approval')
      await hear(SILENCE_RMS, 0.3)
      await say('Stop.')

      expect(list('stop-asked')).toEqual([])
      expect(list('question')).toHaveLength(1)

      transport.setReplyState!('running')
      transport.speak(lastQuestionId(), 'The letter is on its way.')
      await hear(SILENCE_RMS, 2)

      expect(listSpoken().at(-1)).toBe('The letter is on its way.')
    })

    it('takes a longer sentence for a new question', async () => {
      const { say, list } = await waiting()

      await say('No, send it to my sister in Rome.')

      expect(list('question')).toHaveLength(2)
    })
  })

  it('pays once for a fixed sentence and says no early filler', async () => {
    const { transport, say, listSynthesized, listSpoken, services,
      lastQuestionId } = await connected()

    await say('Search the web for me.')
    transport.fill(lastQuestionId(), 'instruction')
    await hear(SILENCE_RMS, 1)

    expect(services.synthesize).not.toHaveBeenCalled()

    for (let count = 0; count < 2; count += 1) {
      await hear(SILENCE_RMS, 8)
      transport.fill(lastQuestionId(), 'instruction')
      await hear(SILENCE_RMS, 3)
    }

    expect(listSpoken()).toEqual(['Notice waiting.', 'Notice waiting.'])
    expect(listSynthesized()).toEqual(['Notice waiting.'])

    transport.announce(lastQuestionId(), 'instruction', 'approval')
    await hear(SILENCE_RMS, 1)

    expect(services.getNotice)
      .toHaveBeenLastCalledWith('approval', 'Search the web for me.')
    expect(listSpoken().at(-1)).toBe('Notice approval.')
  })

  it('tries a lost request again and stops at a refusal', async () => {
    const { transport, say, services, list, lastQuestionId }
      = await connected()
    const refusal = Object.assign(new Error('No credits'), { status: 402 })

    services.synthesize.mockRejectedValueOnce(new Error('Failed to fetch'))
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'One.')
    await hear(SILENCE_RMS, 3)

    expect(services.synthesize).toHaveBeenCalledTimes(2)
    expect(list('failed')).toEqual([])

    services.synthesize.mockRejectedValue(refusal)
    transport.speak(lastQuestionId(), 'Two.')
    await hear(SILENCE_RMS, 1)

    expect(services.synthesize).toHaveBeenCalledTimes(3)
    expect(list('failed'))
      .toEqual([{ type: 'failed', service: 'read-aloud', exception: refusal }])

    services.transcribe.mockRejectedValue(refusal)
    await say('And now?')

    expect(list('failed').at(-1))
      .toMatchObject({ service: 'dictation', exception: refusal })
  })

  it('stops the voice when the user asks for silence', async () => {
    const { transport, say, services, context, lastQuestionId }
      = await connected()

    mocks.soundSeconds = 20
    await say('Tell me about the app.')
    transport.speak(lastQuestionId(), 'One.')
    transport.speak(lastQuestionId(), 'Two.')
    await hear(SILENCE_RMS, 1)
    transport.stopSpeaking!()
    transport.speak(lastQuestionId(), 'Three.')
    await hear(SILENCE_RMS, 1)

    expect(context.getScheduledSeconds()).toBe(0)
    expect(services.synthesize).toHaveBeenCalledTimes(1)
  })

  it('goes to standby after a minute without speech', async () => {
    const { say, list } = await connected()

    await vi.advanceTimersByTimeAsync(61_000)

    expect(list('standby')).toHaveLength(1)

    await say('Are you still here?')

    expect(list('active')).toHaveLength(1)
  })

  it('mutes the microphone and closes once', async () => {
    const { transport, track, list, services } = await connected()

    transport.setMuted(true)

    expect(track.enabled).toBe(false)

    const { port } = FakeWorkletNode.last

    await transport.close()
    await transport.close()

    expect(port.postMessage).toHaveBeenCalledWith('stop')
    expect(list('closed')).toEqual([{ type: 'closed', isLost: false }])
    expect(list('usage')).toHaveLength(1)
    expect(services.transcribe).not.toHaveBeenCalled()
  })

  describe('with the voice of the device', () => {
    function lastSpeech(): DeviceSpeech {
      return mocks.speak.mock.lastCall![0]
    }

    it('rests the microphone while the device speaks', async () => {
      const { transport, say, services, list, listSpoken, lastQuestionId }
        = await connected({ isDeviceVoice: true })

      await say('Tell me about the app.')
      transport.speak(lastQuestionId(), 'One.')
      transport.speak(lastQuestionId(), 'Two.')
      lastSpeech().onStart()

      expect(listSpoken()).toEqual(['One.'])

      await say('The sound of the device')

      expect(services.transcribe).toHaveBeenCalledTimes(1)
      expect(mocks.speak).toHaveBeenCalledTimes(1)

      lastSpeech().onEnd()
      await hear(SILENCE_RMS, 1)

      expect(lastSpeech().text).toBe('Two.')

      lastSpeech().onEnd()
      await hear(SILENCE_RMS, 1)
      await say('And what does it cost?')

      expect(list('question')).toHaveLength(2)
      expect(services.synthesize).not.toHaveBeenCalled()
    })

    it('goes on when the browser never reports the end', async () => {
      const { transport, say, lastQuestionId }
        = await connected({ isDeviceVoice: true })

      await say('Tell me about the app.')
      transport.speak(lastQuestionId(), 'One.')
      transport.speak(lastQuestionId(), 'Two.')
      await vi.advanceTimersByTimeAsync(7_000)

      expect(mocks.stopDevice).toHaveBeenCalled()
      expect(lastSpeech().text).toBe('Two.')
    })

    it('reports a language without a voice', async () => {
      const { transport, say, list, lastQuestionId } = await connected({
        isDeviceVoice: true,
        findDeviceVoice: () => null,
      })

      await say('Розкажи про застосунок.')
      transport.speak(lastQuestionId(), 'Це чат.')

      expect(list('failed')[0]!.exception)
        .toBeInstanceOf(DeviceVoiceMissingError)
    })
  })
})
