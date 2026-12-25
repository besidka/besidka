import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSound,
  createSpeaker,
  FakeAudioContext,
  FakeSocket,
  FakeWorkletNode,
  stubVoiceSocket,
} from '../../../setup/helpers/fake-voice-socket'
import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'
import { createXaiVoiceTransport } from '~/utils/voice-chat/xai-voice'

const ANSWER = {
  type: 'websocket' as const,
  url: 'wss://voice.test/realtime',
  protocols: ['token'],
  openingEvents: [{ type: 'session.update', session: { voice: 'eve' } }],
}

async function connected() {
  const events: VoiceTransportEvent[] = []
  const context = new FakeAudioContext()
  const transport = createXaiVoiceTransport({
    microphone: { getAudioTracks: () => [] } as unknown as MediaStream,
    speaker: createSpeaker() as unknown as HTMLAudioElement,
    audioContext: context as unknown as AudioContext,
    onEvent: event => events.push(event),
  })
  const exchange = vi.fn(async () => ANSWER)
  const connecting = transport.connect(exchange)

  await vi.advanceTimersByTimeAsync(0)

  const socket = FakeSocket.last

  socket.open()
  socket.receive({ type: 'session.updated' })
  await connecting

  function listTexts() {
    return socket.sent.flatMap((event) => {
      const { item } = event as { item?: { type: string, content?: any } }

      return item?.type === 'force_message' ? [item.content[0].text] : []
    })
  }

  return {
    transport,
    events,
    context,
    socket,
    exchange,
    listTexts,
    listTypes: () => events.map(event => event.type),
    hear() {
      socket.receive({ type: 'input_audio_buffer.speech_started' })
    },
    words(transcript: string, status?: string) {
      socket.receive({
        type: 'conversation.item.input_audio_transcription.completed',
        transcript,
        ...(status ? { status } : {}),
      })
    },
    silence() {
      socket.receive({ type: 'input_audio_buffer.speech_stopped' })
    },
    ask(id: string, question = 'What is new?') {
      socket.receive({ type: 'response.created' })
      socket.receive({
        type: 'response.function_call_arguments.done',
        call_id: id,
        name: 'ask_besidka',
        arguments: JSON.stringify({ question }),
      })
      socket.receive({ type: 'response.done', response: {} })
    },
    /** The voice makes the sound of a response, much faster than it plays. */
    voice(text: string, seconds: number, status = 'completed') {
      socket.receive({ type: 'response.created' })
      socket.receive({
        type: 'response.output_audio_transcript.delta',
        delta: text,
      })
      socket.receive({
        type: 'response.output_audio.delta',
        delta: createSound(seconds),
      })
      socket.receive({ type: 'response.done', response: { status } })
    },
  }
}

describe('Grok Voice transport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    stubVoiceSocket()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('opens the socket with the token and the settings of the server', async () => {
    const { socket, exchange, listTypes } = await connected()

    expect(exchange).toHaveBeenCalledWith({ type: 'websocket' })
    expect(socket.url).toBe(ANSWER.url)
    expect(socket.protocols).toEqual(['token'])
    expect(socket.sent).toEqual(ANSWER.openingEvents)
    expect(listTypes()).toEqual(['ready'])
  })

  it('stops at once when the service refuses the session', async () => {
    const transport = createXaiVoiceTransport({
      microphone: { getAudioTracks: () => [] } as unknown as MediaStream,
      speaker: createSpeaker() as unknown as HTMLAudioElement,
      audioContext: new FakeAudioContext() as unknown as AudioContext,
      onEvent: () => {},
    })
    const connecting = transport.connect(async () => ANSWER)
    const refusal = expect(connecting).rejects
      .toMatchObject({ code: 'refused' })

    await vi.advanceTimersByTimeAsync(0)
    FakeSocket.last.open()
    FakeSocket.last.receive({ type: 'error', error: { code: 'bad_request' } })

    await refusal
  })

  it('sends the microphone as 24 kHz sound', async () => {
    const { socket } = await connected()

    for (let count = 0; count < 3; count += 1) {
      FakeWorkletNode.last.hear(new Float32Array(1_440).fill(0.5))
    }

    const [event] = socket.sent.slice(1) as { type: string, audio: string }[]

    expect(event!.type).toBe('input_audio_buffer.append')
    expect(atob(event!.audio).length / 2 / 24_000).toBeCloseTo(0.06, 1)
  })

  it('answers the function call at once and reads the text aloud', async () => {
    const { transport, socket, events, ask, hear, words, listTexts }
      = await connected()

    hear()
    words('What is new?')
    ask('call-1')

    expect(events.slice(1).map(event => event.type))
      .toEqual(['user-text', 'question', 'usage'])
    expect(events.at(2)).toMatchObject({ id: 'call-1', text: 'What is new?' })
    expect(socket.sent.at(-1)).toMatchObject({
      item: { type: 'function_call_output', call_id: 'call-1' },
    })

    transport.speak('call-1', 'First.')
    expect(listTexts()).toEqual(['First.'])
  })

  it('joins the parts that come while the voice still reads', async () => {
    const { transport, ask, voice, listTexts } = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    voice('First.', 6)
    transport.speak('call-1', 'Second.')
    transport.speak('call-1', 'Third.')
    expect(listTexts()).toEqual(['First.'])

    await vi.advanceTimersByTimeAsync(4_000)
    expect(listTexts()).toEqual(['First.', 'Second. Third.'])
  })

  it('reports the words when they are heard', async () => {
    const { transport, ask, voice, events } = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    voice('First.', 2)
    expect(events.some(event => event.type === 'voice-text')).toBe(false)

    await vi.advanceTimersByTimeAsync(300)
    expect(events.at(-1)).toMatchObject({
      type: 'voice-text',
      delta: { text: 'First.' },
    })

    const heard = events.length

    await vi.advanceTimersByTimeAsync(1_200)
    expect(events.length).toBeGreaterThan(heard)
  })

  it('stops at once and forgets the rest after an interruption', async () => {
    const { transport, context, ask, voice, hear, words, listTexts }
      = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    voice('First.', 6)
    await vi.advanceTimersByTimeAsync(1_000)
    transport.speak('call-1', 'Second.')

    hear()
    expect(context.getScheduledSeconds()).toBe(0)

    words('Stop, tell me about', 'in_progress')
    transport.speak('call-1', 'Third.')
    words('Stop, tell me about Kyiv.')
    await vi.advanceTimersByTimeAsync(10_000)

    expect(listTexts()).toEqual(['First.'])
    expect(context.getScheduledSeconds()).toBe(0)

    ask('call-2')
    transport.speak('call-2', 'Kyiv.')
    expect(listTexts()).toEqual(['First.', 'Kyiv.'])
  })

  it('goes on after one word and drops the reply to it', async () => {
    const { transport, context, ask, voice, hear, words, silence, events }
      = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    voice('First.', 6)
    await vi.advanceTimersByTimeAsync(1_000)
    hear()
    silence()
    words('Yes.')
    voice('Glad to hear it.', 2)
    await vi.advanceTimersByTimeAsync(7_000)

    const spoken = events.flatMap((event) => {
      return event.type === 'voice-text' ? [event.delta.text] : []
    })

    expect(context.getScheduledSeconds()).toBeCloseTo(5, 0)
    expect(spoken.join('')).toBe('First.')
  })

  it('lets Grok pass on a new question before it reads an answer', async () => {
    const { transport, ask, hear, silence, words, listTexts }
      = await connected()

    ask('call-1')
    hear()
    silence()
    transport.speak('call-1', 'Too late.')
    words('Stop, tell me when it was founded.')

    expect(listTexts()).toEqual([])

    ask('call-2')
    transport.speak('call-2', 'Long ago.')

    expect(listTexts()).toEqual(['Long ago.'])
  })

  it('reads the answer after small talk of the user', async () => {
    const { transport, ask, hear, silence, words, voice, listTexts }
      = await connected()

    ask('call-1')
    hear()
    silence()
    transport.speak('call-1', 'First.')
    words('Do you still hear me?')
    voice('Yes.', 0.5)

    expect(listTexts()).toEqual(['First.'])
  })

  it('leaves a newer question alone when an older one is dropped', async () => {
    const { transport, ask, listTexts } = await connected()

    ask('call-1')
    ask('call-2')
    transport.dropSpeech('call-1')
    transport.speak('call-2', 'New.')

    expect(listTexts()).toEqual(['New.'])
  })

  it('goes on after a noise without words', async () => {
    const { transport, context, ask, voice, hear, silence }
      = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    voice('First.', 6)
    await vi.advanceTimersByTimeAsync(1_000)
    hear()
    silence()
    expect(context.getScheduledSeconds()).toBe(0)

    await vi.advanceTimersByTimeAsync(3_100)
    expect(context.getScheduledSeconds()).toBeGreaterThan(1)
  })

  it('makes the rest of a text again that a noise cut off', async () => {
    const { transport, socket, ask, voice, listTexts } = await connected()

    ask('call-1')
    transport.speak('call-1', 'First half. Second half.')
    voice('First half.', 1, 'cancelled')
    expect(listTexts()).toEqual(['First half. Second half.', 'Second half.'])
    expect(socket.close).not.toHaveBeenCalled()
  })

  it('asks for a sentence of its own with a separate instruction', async () => {
    const { transport, socket, ask } = await connected()

    ask('call-1')
    transport.announce('call-1', 'Say that the rest is on the screen.')

    expect(socket.sent.at(-1)).toMatchObject({
      type: 'response.create',
      response: {
        instructions: expect.stringContaining('the rest is on the screen'),
      },
    })
  })

  it('fills a pause for free and reads the answer before it', async () => {
    const { transport, socket, ask, voice, listTexts } = await connected()

    ask('call_1')
    transport.fill('call_1', 'Say that you search.')
    expect(socket.sent.at(-1)).toMatchObject({
      type: 'response.create',
      response: { instructions: expect.stringContaining('you search') },
    })

    transport.fill('call_1', 'Say that you found pages.')
    transport.speak('call_1', 'The answer.')
    voice('One second.', 1)

    expect(listTexts()).toEqual(['The answer.'])
    expect(JSON.stringify(socket.sent)).not.toContain('found pages')
  })

  it('keeps the answer when the user speaks into a filler', async () => {
    const { transport, ask, voice, hear, words, silence, listTexts, context }
      = await connected()

    ask('call_1')
    transport.fill('call_1', 'Say that you search.')
    voice('One second, I am looking.', 3)
    await vi.advanceTimersByTimeAsync(500)
    hear()
    silence()
    words('do you hear me')
    expect(context.getScheduledSeconds()).toBe(0)

    voice('Yes.', 0.5)
    await vi.advanceTimersByTimeAsync(3_500)
    transport.speak('call_1', 'The answer.')

    expect(listTexts()).toEqual(['The answer.'])
  })

  it('keeps an answer that came while a filler plays', async () => {
    const { transport, ask, voice, hear, words, silence, listTexts, context }
      = await connected()

    ask('call_1')
    transport.fill('call_1', 'Say that you search.')
    voice('One second, I am looking.', 4)
    await vi.advanceTimersByTimeAsync(500)
    transport.speak('call_1', 'The answer.')
    hear()
    silence()
    words('thanks I am waiting')
    expect(context.getScheduledSeconds()).toBe(0)

    voice('Of course.', 0.5)
    await vi.advanceTimersByTimeAsync(3_500)

    expect(listTexts()).toEqual(['The answer.'])
  })

  it('goes on when the sound of the answer waits behind a filler', async () => {
    const { transport, ask, voice, hear, words, silence, events }
      = await connected()

    ask('call_1')
    transport.fill('call_1', 'Say that you search.')
    voice('One second.', 2)
    await vi.advanceTimersByTimeAsync(300)
    transport.speak('call_1', 'The answer.')
    voice('The answer.', 2)
    hear()
    silence()
    words('thanks I am waiting')
    voice('Of course.', 0.5)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(events.flatMap((event) => {
      return event.type === 'voice-text' && event.delta.text
        ? [[event.kind, event.delta.text]]
        : []
    })).toEqual([['filler', 'One second.'], ['answer', 'The answer.']])
  })

  it('keeps later parts when the user speaks into a later filler', async () => {
    const { transport, ask, voice, hear, words, silence, listTexts }
      = await connected()

    ask('call_1')
    transport.speak('call_1', 'I will search.')
    voice('I will search.', 1)
    await vi.advanceTimersByTimeAsync(3_000)
    transport.fill('call_1', 'Say that you found pages.')
    voice('I have found eight pages.', 3)
    await vi.advanceTimersByTimeAsync(500)
    hear()
    silence()
    words('thanks I am waiting')
    voice('Of course.', 0.5)
    await vi.advanceTimersByTimeAsync(3_500)
    transport.speak('call_1', 'The answer.')

    expect(listTexts()).toEqual(['I will search.', 'The answer.'])
  })

  it('does not ask again when a filler calls the function', async () => {
    const { transport, socket, ask, listTypes, listTexts } = await connected()

    ask('call_1')
    transport.fill('call_1', 'Say that you search.')
    socket.receive({ type: 'response.created' })
    transport.speak('call_1', 'The answer.')
    socket.receive({
      type: 'response.function_call_arguments.done',
      call_id: 'call_2',
      name: 'ask_besidka',
      arguments: '{}',
    })
    socket.receive({ type: 'response.done', response: {} })

    expect(listTypes().filter(type => type === 'question')).toHaveLength(1)
    expect(listTexts()).toEqual(['The answer.'])
  })

  it('counts the texts that cost money', async () => {
    const { transport, events, ask, voice } = await connected()

    ask('call-1')
    transport.speak('call-1', 'First.')
    await vi.advanceTimersByTimeAsync(10_000)
    voice('First.', 1)

    expect(events.findLast(event => event.type === 'usage')).toEqual({
      type: 'usage',
      usage: {
        activeSeconds: 10,
        standbySeconds: 0,
        tokens: { textInputs: 2 },
      },
    })
  })

  it('counts a minute of silence as standby, but not a wait', async () => {
    const { socket, ask, listTypes } = await connected()
    const alive = setInterval(() => socket.receive({ type: 'ping' }), 10_000)

    ask('call-1')
    await vi.advanceTimersByTimeAsync(90_000)
    expect(listTypes()).not.toContain('standby')
    clearInterval(alive)
  })

  it('ends as lost when the socket falls silent', async () => {
    const { events } = await connected()

    await vi.advanceTimersByTimeAsync(26_000)
    expect(events.at(-1)).toEqual({ type: 'closed', isLost: true })
  })

  it('closes the socket and reports the last seconds', async () => {
    const { transport, socket, events } = await connected()

    await vi.advanceTimersByTimeAsync(3_000)
    await transport.close()

    expect(socket.close).toHaveBeenCalled()
    expect(FakeWorkletNode.last.disconnect).toHaveBeenCalled()
    expect(events.slice(-2)).toEqual([
      {
        type: 'usage',
        usage: {
          activeSeconds: 3,
          standbySeconds: 0,
          tokens: { textInputs: 0 },
        },
      },
      { type: 'closed', isLost: false },
    ])
  })
})
