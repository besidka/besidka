import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakePeer } from '../../../setup/helpers/fake-voice-peer'
import {
  createGoogleLiveTransport,
  listUnreadText,
  parseGoogleLiveUsage,
} from '~/utils/voice-chat/google-live'
import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'

async function connected() {
  const events: VoiceTransportEvent[] = []
  const speaker = {
    pause: vi.fn(),
    play: vi.fn(async () => {}),
    muted: false,
    srcObject: null as unknown,
  }
  const transport = createGoogleLiveTransport({
    microphone: { getAudioTracks: () => [] } as unknown as MediaStream,
    speaker: speaker as unknown as HTMLAudioElement,
    audioContext: {} as AudioContext,
    onEvent: event => events.push(event),
  })
  const { channel, label } = FakePeer.last
  const connecting = transport.connect(async () => {
    return { type: 'webrtc', sdp: 'answer-sdp' }
  })

  channel.isBinary = true
  await vi.advanceTimersByTimeAsync(0)
  channel.open()
  await connecting

  function transcript(source: 'user' | 'model', id: string, text: string) {
    channel.receive({
      event_type: 'output.transcript.start',
      transcript_id: id,
      source,
    })
    channel.receive({
      event_type: 'output.transcript.delta',
      transcript_id: id,
      text,
    })
  }

  return {
    transport,
    events,
    channel,
    label,
    user: (text: string) => transcript('user', 'user-1', text),
    voice: (text: string) => transcript('model', 'model-1', text),
    call(id: string, question = 'What is new?') {
      channel.receive({
        event_type: 'function_call',
        call_id: id,
        name: 'ask_besidka',
        arguments: { question },
      })
    },
    status(status: 'idle' | 'in_progress') {
      channel.receive({ event_type: 'interaction.status_update', status })
    },
    list: (type: VoiceTransportEvent['type']) => {
      return events.filter(event => event.type === type)
    },
  }
}

function answerResult(id: string, answer: string) {
  return {
    event_type: 'function_result',
    call_id: id,
    name: 'ask_besidka',
    is_error: false,
    result: { answer },
  }
}

function textTurn(text: string) {
  return { event_type: 'input', content: [{ type: 'text', text }] }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('RTCPeerConnection', FakePeer)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Gemini Live transport', () => {
  it('is ready as soon as the channel opens', async () => {
    const { events, label } = await connected()

    expect(label).toBe('events')
    expect(events).toEqual([{ type: 'ready' }])
  })

  it('passes on the question with the words of the user', async () => {
    const { user, call, list } = await connected()

    await vi.advanceTimersByTimeAsync(1_000)
    user('What is new?')
    await vi.advanceTimersByTimeAsync(500)
    call('c1', 'What is new today?')

    expect(list('user-text')).toEqual([{
      type: 'user-text',
      delta: { text: 'What is new? ', startMs: 1_000, endMs: 1_000 },
    }])
    expect(list('question')).toEqual([{
      type: 'question',
      id: 'c1',
      offsetMs: 1_000,
      text: 'What is new today?',
    }])
  })

  it('answers the call first and reads the rest turn by turn', async () => {
    const { transport, channel, call, status } = await connected()

    call('c1')
    status('idle')
    transport.speak('c1', 'One.')
    transport.speak('c1', 'Two.')
    transport.speak('c1', 'Three.')

    expect(channel.sent).toEqual([answerResult('c1', 'One.')])

    status('in_progress')
    transport.announce('c1', 'Say it is on the screen.')
    status('idle')

    expect(channel.sent.at(-1)).toEqual(textTurn('[ANSWER] Two. Three.'))

    status('in_progress')
    status('idle')

    expect(channel.sent.at(-1))
      .toEqual(textTurn('[APP NOTE] Say it is on the screen.'))
    expect(channel.sent).toHaveLength(3)
  })

  it('fills a pause and then reads the answer as a text turn', async () => {
    const { transport, channel, user, voice, call, status } = await connected()

    user('What is new?')
    call('c1')
    transport.fill('c1', 'Say that you search.')
    expect(channel.sent.at(-1)).toMatchObject({
      event_type: 'function_result',
      result: { answer: 'not ready yet', note: 'Say that you search.' },
    })

    status('in_progress')
    voice('One second.')
    transport.fill('c1', 'Say that you found pages.')
    transport.speak('c1', 'The answer.')
    status('idle')

    expect(channel.sent.at(-1)).toEqual(textTurn('[ANSWER] The answer.'))
    expect(JSON.stringify(channel.sent)).not.toContain('found pages')
  })

  it('closes the old call when the user asks something newer', async () => {
    const { transport, channel, call, user } = await connected()

    call('c1')
    user('Something else')
    call('c2')
    transport.speak('c1', 'Too late.')

    expect(channel.sent).toEqual([{
      event_type: 'function_result',
      call_id: 'c1',
      name: 'ask_besidka',
      is_error: false,
      result: { note: 'The user has asked something newer.' },
    }])

    transport.speak('c2', 'New.')

    expect(channel.sent.at(-1)).toEqual(answerResult('c2', 'New.'))
  })

  it('closes a stopped call, so that the next question is passed on', async () => {
    const { transport, channel, call, user, list } = await connected()

    user('What is new?')
    call('c1')
    transport.dropSpeech('c1')

    expect(channel.sent).toMatchObject([{
      event_type: 'function_result',
      call_id: 'c1',
      result: { note: expect.stringContaining('The user pressed Stop') },
    }])

    call('c2')

    expect(channel.sent).toMatchObject([{ call_id: 'c1' }, {
      event_type: 'function_result',
      call_id: 'c2',
      result: { note: expect.stringContaining('The user pressed Stop') },
    }])
    expect(list('question')).toHaveLength(1)

    user('And the weather?')
    call('c3', 'What is the weather?')
    transport.speak('c3', 'Sunny.')

    expect(list('question')).toHaveLength(2)
    expect(channel.sent.at(-1)).toEqual(answerResult('c3', 'Sunny.'))
  })

  it('keeps a stopped question stopped when Gemini prints the call', async () => {
    const { transport, user, call, voice, list } = await connected()

    user('What is new?')
    call('c1')
    transport.dropSpeech('c1')
    voice('<function_call>ask_besidka')

    expect(list('question')).toHaveLength(1)
  })

  it('goes on with the answer when Gemini repeats the call', async () => {
    const { transport, channel, call, status, user } = await connected()

    user('What is new?')
    call('c1')
    transport.speak('c1', 'One.')
    status('in_progress')
    transport.speak('c1', 'Two.')
    transport.speak('c1', 'Three.')
    call('c2')
    transport.speak('c2', 'Four.')
    status('idle')
    status('in_progress')
    status('idle')

    expect(channel.sent).toEqual([
      answerResult('c1', 'One.'),
      answerResult('c2', 'Two.'),
      textTurn('[ANSWER] Three. Four.'),
    ])
  })

  it('does not close a newer call when an older answer is dropped', async () => {
    const { transport, channel, call, status, user } = await connected()

    call('c1')
    transport.speak('c1', 'One.')
    status('idle')
    user('Wait, something else')
    call('c2')
    transport.dropSpeech('c1')

    expect(channel.sent).toEqual([answerResult('c1', 'One.')])

    transport.speak('c2', 'New.')

    expect(channel.sent.at(-1)).toEqual(answerResult('c2', 'New.'))
  })

  it('reads and answers on the channel that Google opens', async () => {
    const { transport, channel, events, list } = await connected()
    const serverChannel = FakePeer.last.openServerChannel()

    serverChannel.receive({
      event_type: 'function_call',
      call_id: 'c1',
      name: 'ask_besidka',
      arguments: { question: 'What is new?' },
    })
    transport.speak('c1', 'One.')

    expect(list('question')).toHaveLength(1)
    expect(serverChannel.sent).toEqual([answerResult('c1', 'One.')])
    expect(channel.sent).toEqual([])

    channel.close()
    expect(list('closed')).toEqual([])

    serverChannel.close()
    expect(events.at(-1)).toEqual({ type: 'closed', isLost: true })
  })

  it('goes on after a single word and stops after more', async () => {
    const { transport, channel, call, status, voice, user } = await connected()

    call('c1')
    transport.speak('c1', 'First sentence. Second sentence. Third.')
    status('in_progress')
    voice('First sentence. Second')
    channel.receive({ event_type: 'output.interrupted' })
    user('Yes')
    status('idle')

    expect(channel.sent.at(-1))
      .toEqual(textTurn('[ANSWER] Second sentence. Third.'))

    transport.speak('c1', 'Fourth.')
    status('in_progress')
    voice('Second')
    channel.receive({ event_type: 'output.interrupted' })
    user('Stop it please')
    status('idle')

    expect(channel.sent).toHaveLength(2)
  })

  it('forgets the texts that the call drops', async () => {
    const { transport, channel, call, status } = await connected()

    call('c1')
    transport.speak('c1', 'One.')
    transport.speak('c1', 'Two.')
    transport.dropSpeech('c1')
    status('in_progress')
    status('idle')

    expect(channel.sent).toEqual([answerResult('c1', 'One.')])
  })

  it('asks when Gemini prints the call instead of making it', async () => {
    const { transport, channel, voice, list, status } = await connected()

    voice('<function_call>ask_besidka')
    status('idle')
    transport.speak('printed_1', 'One.')

    expect(list('voice-text')).toEqual([])
    expect(list('question')).toMatchObject([{ id: 'printed_1', text: '' }])
    expect(channel.sent).toEqual([textTurn('[ANSWER] One.')])
  })

  it('reports speech until the transcript of the voice stops', async () => {
    const { channel, voice, list } = await connected()

    voice('Hello')
    await vi.advanceTimersByTimeAsync(1_100)

    expect(list('voice-text')).toHaveLength(3)

    channel.receive({
      event_type: 'output.transcript.stop',
      transcript_id: 'model-1',
    })
    await vi.advanceTimersByTimeAsync(2_000)

    expect(list('voice-text')).toHaveLength(3)
  })

  it('waits in standby after a minute of silence', async () => {
    const { user, call, list, transport } = await connected()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(list('standby')).toHaveLength(1)

    user('Hi')
    expect(list('active')).toHaveLength(1)

    call('c1')
    await vi.advanceTimersByTimeAsync(130_000)
    expect(list('standby')).toHaveLength(1)

    transport.dropSpeech('c1')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(list('standby')).toHaveLength(2)
  })

  it('reports the time and the tokens, also at the end', async () => {
    const { channel, list, transport } = await connected()

    await vi.advanceTimersByTimeAsync(10_000)
    channel.receive({
      event_type: 'interaction.status_update',
      status: 'idle',
      usage: {
        total_tokens: 100,
        input_tokens_by_modality: [{ modality: 'audio', tokens: 80 }],
        output_tokens_by_modality: [{ modality: 'audio', tokens: 20 }],
      },
    })

    const closing = transport.close()

    expect(channel.sent).toEqual([{ event_type: 'interaction.complete' }])
    channel.receive({ event_type: 'interaction.completed', usage: {} })
    await closing

    expect(list('usage').at(-1)).toMatchObject({
      usage: {
        activeSeconds: 10,
        standbySeconds: 0,
        tokens: { inputAudioTokens: 80, outputAudioTokens: 20 },
      },
    })
    expect(list('closed')).toEqual([{ type: 'closed', isLost: false }])
  })
})

describe('parseGoogleLiveUsage', () => {
  it('splits cached tokens off and counts thinking as text', () => {
    expect(parseGoogleLiveUsage({
      total_tokens: 1_000,
      input_tokens_by_modality: [
        { modality: 'text', tokens: 300 },
        { modality: 'audio', tokens: 200 },
      ],
      cached_tokens_by_modality: [
        { modality: 'text', tokens: 100 },
        { modality: 'audio', tokens: 50 },
      ],
      output_tokens_by_modality: [
        { modality: 'audio', tokens: 90 },
        { modality: 'text', tokens: 5 },
      ],
      total_thought_tokens: 20,
    })).toEqual({
      inputAudioTokens: 150,
      cachedInputAudioTokens: 50,
      outputAudioTokens: 90,
      inputTextTokens: 200,
      cachedInputTextTokens: 100,
      outputTextTokens: 25,
    })
  })

  it('has nothing for an event without counts', () => {
    expect(parseGoogleLiveUsage(undefined)).toBeNull()
    expect(parseGoogleLiveUsage({ total_tokens: 0 })).toBeNull()
  })
})

describe('listUnreadText', () => {
  it('starts again with the sentence that was cut', () => {
    expect(listUnreadText('One. Two is long. Three.', 9))
      .toBe('Two is long. Three.')
    expect(listUnreadText('Only one sentence.', 6)).toBe('Only one sentence.')
  })
})
