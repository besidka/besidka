import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'
import {
  createOpenAiLiveTransport,
  parseOpenAiLiveEvent,
} from '~/utils/voice-chat/openai-live'

class FakeChannel extends EventTarget {
  readyState = 'open'
  sent: Record<string, unknown>[] = []

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  receive(event: unknown) {
    this.dispatchEvent(new MessageEvent('message', {
      data: typeof event === 'string' ? event : JSON.stringify(event),
    }))
  }
}

class FakePeer extends EventTarget {
  static last: FakePeer
  channel = new FakeChannel()
  iceGatheringState = 'complete'
  connectionState = 'new'
  localDescription: { sdp: string } | null = null
  answer: unknown = null
  tracks: unknown[] = []
  close = vi.fn()

  constructor() {
    super()
    FakePeer.last = this
  }

  createDataChannel() {
    return this.channel
  }

  addTrack(track: unknown) {
    this.tracks.push(track)
  }

  async createOffer() {
    return { type: 'offer', sdp: 'offer-sdp' }
  }

  async setLocalDescription(description: { sdp: string }) {
    this.localDescription = description
  }

  async setRemoteDescription(answer: unknown) {
    this.answer = answer
  }

  changeState(state: string) {
    this.connectionState = state
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}

function setup() {
  const events: VoiceTransportEvent[] = []
  const track = { enabled: true }
  const speaker = {
    pause: vi.fn(),
    play: vi.fn(async () => {}),
    muted: false,
    srcObject: null as unknown,
  }
  const transport = createOpenAiLiveTransport({
    microphone: { getAudioTracks: () => [track] } as unknown as MediaStream,
    speaker: speaker as unknown as HTMLAudioElement,
    onEvent: event => events.push(event),
  })

  return { transport, events, track, speaker, peer: FakePeer.last }
}

async function connected() {
  const context = setup()
  const connecting = context.transport.connect(async () => 'answer-sdp')

  await vi.advanceTimersByTimeAsync(0)
  context.peer.channel.receive({ type: 'session.started' })
  await connecting

  return context
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('RTCPeerConnection', FakePeer)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('OpenAI Live transport', () => {
  it('connects with the microphone and waits for the session', async () => {
    const { transport, peer, track, events } = setup()
    const exchange = vi.fn(async () => 'answer-sdp')
    const connecting = transport.connect(exchange)

    await vi.advanceTimersByTimeAsync(0)
    transport.speak('q1', 'too early')

    expect(exchange).toHaveBeenCalledWith('offer-sdp')
    expect(peer.answer).toEqual({ type: 'answer', sdp: 'answer-sdp' })
    expect(peer.tracks).toEqual([track])
    expect(peer.channel.sent).toEqual([])

    peer.channel.receive({ type: 'session.started' })
    await connecting

    expect(events).toEqual([{ type: 'ready' }])
  })

  it('sends only the events that our server allows', async () => {
    const { transport, peer, track } = await connected()

    transport.speak('q1', 'Canberra.')
    transport.inform(null, 'A fact.')
    transport.setMuted(true)

    expect(track.enabled).toBe(false)

    transport.setMuted(false)

    expect(track.enabled).toBe(true)
    expect(peer.channel.sent).toEqual([
      {
        event_id: 'besidka_1',
        type: 'session.commentary.append',
        delegation_id: 'q1',
        content: 'Canberra.',
      },
      {
        event_id: 'besidka_2',
        type: 'session.thinking.append',
        delegation_id: null,
        content: 'A fact.',
      },
      { event_id: 'besidka_3', type: 'session.input_audio.mute' },
      { event_id: 'besidka_4', type: 'session.input_audio.unmute' },
    ])
  })

  it('closes, keeps the final seconds and releases once', async () => {
    const { transport, peer, events, speaker } = await connected()
    const closing = transport.close()

    expect(speaker.muted).toBe(true)
    expect(peer.channel.sent.at(-1)).toMatchObject({ type: 'session.close' })

    peer.channel.receive({
      type: 'session.closed',
      reason: 'close_requested',
      usage: { active_seconds: 40, paused_seconds: 3, seconds: 43 },
    })
    await closing

    expect(events.slice(1)).toEqual([
      { type: 'usage', seconds: { activeSeconds: 40, standbySeconds: 3 } },
      { type: 'closed', isLost: false },
    ])
    expect(peer.close).toHaveBeenCalledOnce()
  })

  it('tells an end by the provider from a lost connection', async () => {
    const { peer, events } = await connected()

    peer.channel.receive({ type: 'session.closed', reason: 'expired' })

    expect(events.at(-1)).toEqual({ type: 'closed', isLost: false })
  })

  it('closes also when the provider does not answer', async () => {
    const { transport, events } = await connected()
    const closing = transport.close()

    await vi.advanceTimersByTimeAsync(3_000)
    await closing

    expect(events.at(-1)).toEqual({ type: 'closed', isLost: false })
  })

  it('survives a short network change and reports a lost one', async () => {
    const { peer, events } = await connected()

    peer.changeState('disconnected')
    await vi.advanceTimersByTimeAsync(5_000)
    peer.changeState('connected')
    await vi.advanceTimersByTimeAsync(20_000)

    expect(events).toHaveLength(1)

    peer.changeState('disconnected')
    await vi.advanceTimersByTimeAsync(8_000)

    expect(events.at(-1)).toEqual({ type: 'closed', isLost: true })
  })

  it('releases everything when the start fails', async () => {
    const refused = setup()
    const failure = new Error('refused')

    await expect(refused.transport.connect(async () => {
      throw failure
    })).rejects.toBe(failure)
    expect(refused.peer.close).toHaveBeenCalledOnce()

    const silent = setup()
    const connecting = expect(silent.transport.connect(async () => 'answer'))
      .rejects.toMatchObject({ code: 'timeout' })

    await vi.advanceTimersByTimeAsync(15_000)
    await connecting

    const blocked = setup()
    const failing = expect(blocked.transport.connect(async () => 'answer'))
      .rejects.toMatchObject({ code: 'connection-failed' })

    await vi.advanceTimersByTimeAsync(0)
    blocked.peer.changeState('failed')
    await failing
  })

  it('ignores what it does not know', async () => {
    const { peer, events } = await connected()

    peer.channel.receive('not json')
    peer.channel.receive('null')
    peer.channel.receive({ type: 'session.commentary.appended' })
    peer.channel.receive({ type: 'session.delegation.created' })

    expect(events).toHaveLength(1)
  })
})

describe('parseOpenAiLiveEvent', () => {
  it('reads the recorded shapes', () => {
    expect(parseOpenAiLiveEvent({
      type: 'session.input_transcript.delta',
      start_ms: 1400,
      end_ms: 1600,
      delta: ' Пр',
    })).toEqual({
      type: 'user-text',
      delta: { text: ' Пр', startMs: 1400, endMs: 1600 },
    })
    expect(parseOpenAiLiveEvent({
      type: 'session.delegation.created',
      offset_ms: 12400,
      delegation: { id: 'item_1', type: 'delegation', target: 'client' },
    })).toEqual({ type: 'question', id: 'item_1', offsetMs: 12400 })
    expect(parseOpenAiLiveEvent({
      type: 'session.usage.updated',
      usage: { active_seconds: 15, paused_seconds: 0, seconds: 15 },
    })).toEqual({
      type: 'usage',
      seconds: { activeSeconds: 15, standbySeconds: 0 },
    })
    expect(parseOpenAiLiveEvent({ type: 'session.paused' }))
      .toEqual({ type: 'standby' })
    expect(parseOpenAiLiveEvent({
      type: 'error', error: { code: 'rate_limit', message: 'text' },
    })).toEqual({ type: 'error', code: 'rate_limit' })
  })
})
