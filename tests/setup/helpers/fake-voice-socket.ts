import { vi } from 'vitest'
import { encodePcm, PCM_SAMPLE_RATE } from '~/utils/voice-chat/pcm'

interface FakeSource {
  buffer: { length: number } | null
  startAt: number
  isStopped: boolean
}

/** An `AudioContext` whose clock the test moves with the fake timers. */
export class FakeAudioContext {
  sampleRate = 48_000
  createdAt = Date.now()
  sources: FakeSource[] = []
  silence = {
    offset: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }

  audioWorklet = { addModule: vi.fn(async () => {}) }

  get currentTime() {
    return (Date.now() - this.createdAt) / 1_000
  }

  createConstantSource() {
    return this.silence
  }

  createMediaStreamDestination() {
    return { stream: 'player-stream' }
  }

  createMediaStreamSource() {
    return { connect: vi.fn(), disconnect: vi.fn() }
  }

  createBuffer(_channels: number, length: number) {
    return { length, copyToChannel: vi.fn() }
  }

  createBufferSource() {
    const source: FakeSource = { buffer: null, startAt: 0, isStopped: false }

    this.sources.push(source)

    return Object.assign(source, {
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: (startAt: number) => {
        source.startAt = startAt
      },
      stop: () => {
        source.isStopped = true
      },
    })
  }

  /** Seconds of sound that were scheduled and not stopped. */
  getScheduledSeconds() {
    return this.sources
      .filter(source => !source.isStopped)
      .reduce((sum, source) => sum + (source.buffer?.length ?? 0), 0)
      / PCM_SAMPLE_RATE
  }
}

/** The worklet node of the microphone; `last` is the newest one. */
export class FakeWorkletNode {
  static last: FakeWorkletNode
  port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: vi.fn(),
  }

  disconnect = vi.fn()

  constructor() {
    FakeWorkletNode.last = this
  }

  hear(samples: Float32Array) {
    this.port.onmessage?.({ data: { samples, rms: 0 } })
  }
}

/** Stands in for `WebSocket`; `last` is the newest one. */
export class FakeSocket extends EventTarget {
  static readonly OPEN = 1
  static last: FakeSocket
  readyState = 0
  binaryType = 'blob'
  sent: Record<string, unknown>[] = []

  constructor(readonly url: string, readonly protocols: string[]) {
    super()
    FakeSocket.last = this
  }

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  open() {
    this.readyState = FakeSocket.OPEN
    this.dispatchEvent(new Event('open'))
  }

  receive(event: unknown) {
    this.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify(event),
    }))
  }

  close = vi.fn(() => {
    if (this.readyState !== 3) {
      this.readyState = 3
      this.dispatchEvent(new Event('close'))
    }
  })
}

/** Sound of this length as the providers send it. */
export function createSound(seconds: number, level: number = 0.5): string {
  return encodePcm(
    new Float32Array(Math.round(seconds * PCM_SAMPLE_RATE)).fill(level),
  )
}

export function stubVoiceSocket() {
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode)
}

export function createSpeaker() {
  return {
    pause: vi.fn(),
    play: vi.fn(async () => {}),
    muted: false,
    srcObject: null as unknown,
  }
}
