import type { VoiceTransportOptions } from '~/utils/voice-chat/transport'
import { VoiceTransportError } from '~/utils/voice-chat/transport'

const ICE_GATHERING_WAIT_MS = 2_000

const READY_TIMEOUT_MS = 15_000

const CLOSE_TIMEOUT_MS = 3_000

/** A short network change can heal by itself. */
const DISCONNECT_GRACE_MS = 8_000

export interface WebRtcSessionOptions extends VoiceTransportOptions {
  /** The label that the provider expects for the channel with the events. */
  channelLabel: string
  /** Gemini is ready with the open channel, GPT-Live says so in an event. */
  isReadyWhenOpen: boolean
  onServerEvent: (event: Record<string, unknown>) => void
}

/**
 * The part of a WebRTC voice session that is the same for every provider:
 * the peer connection, the channel with JSON events and the end of both.
 */
export interface WebRtcSession {
  connect: (exchange: (offer: string) => Promise<string>) => Promise<void>
  markReady: () => void
  send: (event: Record<string, unknown>) => void
  setMicrophoneMuted: (isMuted: boolean) => void
  /** The provider confirmed the end: closes at once, and not as lost. */
  confirmClosed: () => void
  /** Sends the last event and waits a moment for the confirmation. */
  close: (lastEvent: Record<string, unknown>) => Promise<void>
}

async function waitForIceGathering(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === 'complete') {
    return
  }

  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ICE_GATHERING_WAIT_MS)

    peer.addEventListener('icegatheringstatechange', () => {
      if (peer.iceGatheringState !== 'complete') {
        return
      }

      clearTimeout(timer)
      resolve()
    })
  })
}

/** OpenAI sends its events as text, Google sends the same JSON as bytes. */
function readMessage(data: unknown): string {
  return typeof data === 'string'
    ? data
    : new TextDecoder().decode(data as ArrayBuffer)
}

export function createWebRtcSession(
  options: WebRtcSessionOptions,
): WebRtcSession {
  const { microphone, speaker, onEvent } = options
  const peer = new RTCPeerConnection()
  /** Ours, and with Google also one that the server opens. */
  const channels: RTCDataChannel[] = []

  let isReady = false
  let isClosing = false
  let isClosed = false
  let isClosedByProvider = false
  let disconnectTimer: ReturnType<typeof setTimeout> | undefined
  let settleReady: ((error?: VoiceTransportError) => void) | null = null
  let settleClose: (() => void) | null = null

  function release(): void {
    if (isClosed) {
      return
    }

    isClosed = true
    clearTimeout(disconnectTimer)
    settleReady?.(new VoiceTransportError('closed'))
    settleClose?.()
    peer.close()
    speaker.pause()
    speaker.srcObject = null
    onEvent({ type: 'closed', isLost: !isClosing && !isClosedByProvider })
  }

  function markReady(): void {
    if (isReady || isClosed) {
      return
    }

    isReady = true
    settleReady?.()
    onEvent({ type: 'ready' })
  }

  /** The newest one: Google's own client also writes to that one. */
  function findOpenChannel(): RTCDataChannel | undefined {
    return channels.findLast(channel => channel.readyState === 'open')
  }

  function send(event: Record<string, unknown>): void {
    if (!isReady || isClosed) {
      return
    }

    findOpenChannel()?.send(JSON.stringify(event))
  }

  function onMessage(message: MessageEvent): void {
    let event: unknown

    try {
      event = JSON.parse(readMessage(message.data))
    } catch {
      return
    }

    if (event && typeof event === 'object') {
      options.onServerEvent(event as Record<string, unknown>)
    }
  }

  function onChannelClose(): void {
    const isInUse = channels.some((channel) => {
      return ['connecting', 'open'].includes(channel.readyState)
    })

    if (!isInUse) {
      release()
    }
  }

  function addChannel(channel: RTCDataChannel): void {
    channel.binaryType = 'arraybuffer'
    channels.push(channel)
    channel.addEventListener('message', onMessage)
    channel.addEventListener('close', onChannelClose)

    if (options.isReadyWhenOpen) {
      channel.addEventListener('open', markReady)
    }
  }

  function onConnectionStateChange(): void {
    clearTimeout(disconnectTimer)

    if (['failed', 'closed'].includes(peer.connectionState)) {
      settleReady?.(new VoiceTransportError('connection-failed'))
      release()

      return
    }

    if (peer.connectionState === 'disconnected') {
      disconnectTimer = setTimeout(release, DISCONNECT_GRACE_MS)
    }
  }

  function onTrack(event: RTCTrackEvent): void {
    speaker.srcObject = event.streams[0] ?? new MediaStream([event.track])
    speaker.play().catch(() => {
      onEvent({ type: 'error', code: 'playback-blocked' })
    })
  }

  speaker.muted = false
  addChannel(peer.createDataChannel(options.channelLabel))
  peer.addEventListener('datachannel', event => addChannel(event.channel))
  peer.addEventListener('connectionstatechange', onConnectionStateChange)
  peer.addEventListener('track', onTrack)

  for (const track of microphone.getAudioTracks()) {
    peer.addTrack(track, microphone)
  }

  async function connect(
    exchange: (offer: string) => Promise<string>,
  ): Promise<void> {
    const ready = new Promise<void>((resolve, reject) => {
      settleReady = (error) => {
        settleReady = null

        if (error) {
          reject(error)

          return
        }

        resolve()
      }
    })
    let readyTimer: ReturnType<typeof setTimeout> | undefined

    ready.catch(() => {})

    try {
      await peer.setLocalDescription(await peer.createOffer())
      await waitForIceGathering(peer)

      const answer = await exchange(peer.localDescription?.sdp ?? '')

      if (isClosed) {
        throw new VoiceTransportError('closed')
      }

      await peer.setRemoteDescription({ type: 'answer', sdp: answer })
      readyTimer = setTimeout(() => {
        settleReady?.(new VoiceTransportError('timeout'))
      }, READY_TIMEOUT_MS)
      await ready
    } catch (exception) {
      isClosing = true
      release()

      throw exception
    } finally {
      clearTimeout(readyTimer)
    }
  }

  async function close(lastEvent: Record<string, unknown>): Promise<void> {
    if (isClosed || isClosing) {
      return
    }

    isClosing = true
    speaker.muted = true

    if (!isReady || !findOpenChannel()) {
      release()

      return
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, CLOSE_TIMEOUT_MS)

      settleClose = () => {
        clearTimeout(timer)
        resolve()
      }
      send(lastEvent)
    })
    release()
  }

  return {
    connect,
    markReady,
    send,
    setMicrophoneMuted(isMuted) {
      for (const track of microphone.getAudioTracks()) {
        track.enabled = !isMuted
      }
    },
    confirmClosed() {
      isClosedByProvider = true
      release()
    },
    close,
  }
}
