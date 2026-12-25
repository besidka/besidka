import { vi } from 'vitest'

/** The data channel of a voice session, without a network. */
export class FakeChannel extends EventTarget {
  readyState = 'open'
  sent: Record<string, unknown>[] = []

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  open() {
    this.dispatchEvent(new Event('open'))
  }

  receive(event: unknown) {
    this.dispatchEvent(new MessageEvent('message', {
      data: typeof event === 'string' ? event : JSON.stringify(event),
    }))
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

  changeState(state: string) {
    this.connectionState = state
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}
