import type {
  VoiceTransport,
  VoiceTransportEvent,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { VoiceTransportError } from '~/utils/voice-chat/transport'

/** The label that OpenAI expects for the channel with the events. */
const DATA_CHANNEL_LABEL = 'oai-events'

const ICE_GATHERING_WAIT_MS = 2_000

const READY_TIMEOUT_MS = 15_000

const CLOSE_TIMEOUT_MS = 3_000

/** A short network change can heal by itself. */
const DISCONNECT_GRACE_MS = 8_000

type ServerEvent = Record<string, unknown> & { type?: unknown }

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : {}
}

/** The provider's event as ours. Null for events the call does not use. */
export function parseOpenAiLiveEvent(
  event: ServerEvent,
): VoiceTransportEvent | null {
  switch (event.type) {
    case 'session.started':
      return { type: 'ready' }
    case 'session.input_transcript.delta':
    case 'session.output_transcript.delta':
      return {
        type: event.type === 'session.input_transcript.delta'
          ? 'user-text'
          : 'voice-text',
        delta: {
          text: typeof event.delta === 'string' ? event.delta : '',
          startMs: readNumber(event.start_ms),
          endMs: readNumber(event.end_ms),
        },
      }
    case 'session.delegation.created': {
      const { id } = readRecord(event.delegation)

      return typeof id === 'string'
        ? { type: 'question', id, offsetMs: readNumber(event.offset_ms) }
        : null
    }
    case 'session.usage.updated':
    case 'session.closed': {
      const usage = readRecord(event.usage)

      return {
        type: 'usage',
        seconds: {
          activeSeconds: readNumber(usage.active_seconds),
          standbySeconds: readNumber(usage.paused_seconds),
        },
      }
    }
    case 'session.paused':
      return { type: 'standby' }
    case 'session.resumed':
      return { type: 'active' }
    case 'error': {
      const { code } = readRecord(event.error)

      return {
        type: 'error',
        code: typeof code === 'string' ? code : 'unknown',
      }
    }
    default:
      return null
  }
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

export function createOpenAiLiveTransport(
  options: VoiceTransportOptions,
): VoiceTransport {
  const { microphone, speaker, onEvent } = options
  const peer = new RTCPeerConnection()
  const channel = peer.createDataChannel(DATA_CHANNEL_LABEL)
  let isReady = false
  let isClosing = false
  let isClosed = false
  let isClosedByProvider = false
  let eventCount = 0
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

  function send(event: Record<string, unknown>): void {
    if (!isReady || isClosed || channel.readyState !== 'open') {
      return
    }

    eventCount += 1
    channel.send(JSON.stringify({
      event_id: `besidka_${eventCount}`,
      ...event,
    }))
  }

  function onMessage(message: MessageEvent): void {
    let serverEvent: ServerEvent

    try {
      serverEvent = readRecord(JSON.parse(String(message.data)))
    } catch {
      return
    }

    const event = parseOpenAiLiveEvent(serverEvent)

    if (event?.type === 'ready') {
      isReady = true
      settleReady?.()
    }

    if (event) {
      onEvent(event)
    }

    if (serverEvent.type === 'session.closed') {
      isClosedByProvider = true
      release()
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
  channel.addEventListener('message', onMessage)
  channel.addEventListener('close', release)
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

  async function close(): Promise<void> {
    if (isClosed || isClosing) {
      return
    }

    isClosing = true
    speaker.muted = true

    if (!isReady || channel.readyState !== 'open') {
      release()

      return
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, CLOSE_TIMEOUT_MS)

      settleClose = () => {
        clearTimeout(timer)
        resolve()
      }
      send({ type: 'session.close' })
    })
    release()
  }

  return {
    connect,
    speak(questionId, text) {
      send({
        type: 'session.commentary.append',
        delegation_id: questionId,
        content: text,
      })
    },
    inform(questionId, text) {
      send({
        type: 'session.thinking.append',
        delegation_id: questionId,
        content: text,
      })
    },
    setMuted(isMuted) {
      for (const track of microphone.getAudioTracks()) {
        track.enabled = !isMuted
      }

      send({
        type: isMuted
          ? 'session.input_audio.mute'
          : 'session.input_audio.unmute',
      })
    },
    close,
  }
}
