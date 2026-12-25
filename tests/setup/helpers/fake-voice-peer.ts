import { vi } from 'vitest'

/** The data channel of a voice session, without a network. */
export class FakeChannel extends EventTarget {
  readyState = 'open'
  /** What browsers start with. A Blob cannot be read at once. */
  binaryType = 'blob'
  /** Google sends its events as bytes, OpenAI as text. */
  isBinary = false
  sent: Record<string, unknown>[] = []

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  close() {
    this.readyState = 'closed'
    this.dispatchEvent(new Event('close'))
  }

  open() {
    this.dispatchEvent(new Event('open'))
  }

  receive(event: unknown) {
    const text = typeof event === 'string' ? event : JSON.stringify(event)

    this.dispatchEvent(new MessageEvent('message', {
      data: this.isBinary ? this.encode(text) : text,
    }))
  }

  private encode(text: string): ArrayBuffer | Blob {
    const bytes = new TextEncoder().encode(text)

    return this.binaryType === 'arraybuffer' ? bytes.buffer : new Blob([bytes])
  }
}

/** Stands in for `RTCPeerConnection`; `last` is the newest one. */
export class FakePeer extends EventTarget {
  static last: FakePeer
  channel = new FakeChannel()
  label = ''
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

  createDataChannel(label: string) {
    this.label = label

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

  /** Google opens a channel of its own and sends its events there. */
  openServerChannel(): FakeChannel {
    const channel = new FakeChannel()

    channel.isBinary = true
    this.dispatchEvent(Object.assign(new Event('datachannel'), { channel }))
    channel.open()

    return channel
  }

  changeState(state: string) {
    this.connectionState = state
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}
