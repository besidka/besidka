import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSound,
  createSpeaker,
  FakeAudioContext,
  FakeSocket,
  stubVoiceSocket,
} from '../../../setup/helpers/fake-voice-socket'
import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'
import { createVercelLiveTransport } from '~/utils/voice-chat/vercel-live'

const ANSWER = {
  type: 'websocket' as const,
  url: 'wss://gateway.test/live',
  protocols: ['v1', 'token'],
  openingEvents: [{ type: 'session.start', session: {} }],
}

function createTransport() {
  const events: VoiceTransportEvent[] = []
  const context = new FakeAudioContext()
  const transport = createVercelLiveTransport({
    microphone: { getAudioTracks: () => [] } as unknown as MediaStream,
    speaker: createSpeaker() as unknown as HTMLAudioElement,
    audioContext: context as unknown as AudioContext,
    onEvent: event => events.push(event),
  })

  return { transport, events, context }
}

async function connected() {
  const created = createTransport()
  const connecting = created.transport.connect(async () => ANSWER)

  await vi.advanceTimersByTimeAsync(0)

  const socket = FakeSocket.last

  socket.open()
  socket.receive({ type: 'session.started' })
  await connecting

  return { ...created, socket }
}

describe('Vercel GPT-Live transport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    stubVoiceSocket()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('speaks the events of GPT-Live over the socket', async () => {
    const { transport, socket, events } = await connected()

    socket.receive({
      type: 'session.delegation.created',
      offset_ms: 400,
      delegation: { id: 'item_1' },
    })
    transport.speak('item_1', 'The answer.')

    expect(events).toEqual([
      { type: 'ready' },
      { type: 'question', id: 'item_1', offsetMs: 400 },
    ])
    expect(socket.sent).toEqual([
      ANSWER.openingEvents[0],
      expect.objectContaining({
        type: 'session.commentary.append',
        delegation_id: 'item_1',
        content: 'The answer.',
      }),
    ])
  })

  it('leaves out pauses while the sound is late', async () => {
    const { socket, context } = await connected()

    function hear(seconds: number, level: number) {
      socket.receive({
        type: 'session.output_audio.delta',
        delta: createSound(seconds, level),
      })
    }

    hear(1, 0.5)
    hear(0.1, 0)
    expect(context.getScheduledSeconds()).toBeCloseTo(1, 2)

    hear(0.1, 0.5)
    expect(context.getScheduledSeconds()).toBeCloseTo(1.1, 2)
  })

  it('counts the seconds of the gateway', async () => {
    const { transport, socket, events } = await connected()
    const closing = transport.close()

    expect(socket.sent.at(-1)).toMatchObject({ type: 'session.close' })
    socket.receive({ type: 'session.closed', usage: { seconds: 26.4 } })
    await closing

    expect(events.slice(1)).toEqual([
      { type: 'usage', usage: { activeSeconds: 26.4, standbySeconds: 0 } },
      { type: 'closed', isLost: false },
    ])
  })

  it('counts a minute of silence as standby', async () => {
    const { socket, events } = await connected()
    const alive = setInterval(() => {
      socket.receive({
        type: 'session.output_audio.delta',
        delta: createSound(0.1, 0),
      })
    }, 1_000)

    await vi.advanceTimersByTimeAsync(61_000)
    clearInterval(alive)
    expect(events.at(-1)).toEqual({ type: 'standby' })
  })

  it('counts no standby while the user hears only fillers', async () => {
    const { transport, socket, events } = await connected()

    socket.receive({
      type: 'session.delegation.created',
      delegation: { id: 'item_1' },
    })
    transport.fill('item_1', 'Say that you search.')
    expect(socket.sent.at(-1)).toMatchObject({
      type: 'session.commentary.append',
      content: 'Say that you search.',
    })

    await vi.advanceTimersByTimeAsync(61_000)
    expect(events.map(event => event.type)).not.toContain('standby')
  })

  it('fails when the socket closes before the session starts', async () => {
    const { transport, events } = createTransport()
    const connecting = transport.connect(async () => ANSWER)
    const refused = expect(connecting).rejects
      .toMatchObject({ code: 'connection-failed' })

    await vi.advanceTimersByTimeAsync(0)
    FakeSocket.last.open()
    FakeSocket.last.close()
    await refused
    expect(events).toEqual([{ type: 'closed', isLost: true }])
  })

  it('refuses the answer of another kind of connection', async () => {
    const { transport } = createTransport()

    await expect(transport.connect(async () => {
      return { type: 'webrtc', sdp: 'v=0' }
    })).rejects.toMatchObject({ code: 'connection-failed' })
  })
})
