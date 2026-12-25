import type { PcmCapture } from '~/utils/voice-chat/pcm-capture'
import { startPcmCapture } from '~/utils/voice-chat/pcm-capture'
import type { PcmPlayer } from '~/utils/voice-chat/pcm-player'
import { createPcmPlayer } from '~/utils/voice-chat/pcm-player'
import type {
  VoiceConnection,
  VoiceExchange,
  VoiceTextKind,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { VoiceTransportError } from '~/utils/voice-chat/transport'

const READY_TIMEOUT_MS = 15_000

const CLOSE_TIMEOUT_MS = 3_000

/**
 * A socket notices a lost network only after minutes. Every provider here
 * sends something at least every ten seconds.
 */
const SILENT_SOCKET_LIMIT_MS = 25_000

export interface WebSocketSessionOptions extends VoiceTransportOptions {
  /** The provider's event for a piece of the user's sound. */
  createAudioEvent: (base64: string) => Record<string, unknown>
  onServerEvent: (event: Record<string, unknown>) => void
  onSpokenText?: (text: string, kind: VoiceTextKind) => void
  onTick?: () => void
}

export interface WebSocketSession extends VoiceConnection {
  player: PcmPlayer
}

function readEvent(data: unknown): Record<string, unknown> | null {
  try {
    const event: unknown = JSON.parse(data instanceof ArrayBuffer
      ? new TextDecoder().decode(data)
      : String(data))

    return event && typeof event === 'object'
      ? event as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

/**
 * The connection of a provider without WebRTC for browsers. The sound goes
 * as JSON events through a socket to the provider, so this file also records
 * and plays it.
 */
export function createWebSocketSession(
  options: WebSocketSessionOptions,
): WebSocketSession {
  const { audioContext, microphone, speaker, onEvent } = options
  const player = createPcmPlayer({
    context: audioContext,
    speaker,
    onText: (text, kind) => options.onSpokenText?.(text, kind),
    onTick: () => options.onTick?.(),
    onBlocked: () => onEvent({ type: 'error', code: 'playback-blocked' }),
  })
  let socket: WebSocket | null = null
  let capture: PcmCapture | null = null
  let isReady = false
  let isClosing = false
  let isClosed = false
  let isClosedByProvider = false
  let silenceTimer: ReturnType<typeof setTimeout> | undefined
  let settleReady: ((error?: VoiceTransportError) => void) | null = null
  let settleClose: (() => void) | null = null

  speaker.muted = false

  function release(): void {
    if (isClosed) {
      return
    }

    isClosed = true
    clearTimeout(silenceTimer)
    settleReady?.(new VoiceTransportError('connection-failed'))
    settleClose?.()
    capture?.stop()
    player.stop()
    socket?.close()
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

  function send(event: Record<string, unknown>): void {
    if (isReady && !isClosed && socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(event))
    }
  }

  function watchSocket(): void {
    clearTimeout(silenceTimer)
    silenceTimer = setTimeout(release, SILENT_SOCKET_LIMIT_MS)
  }

  function onMessage(message: MessageEvent): void {
    const event = readEvent(message.data)

    if (isClosed) {
      return
    }

    watchSocket()

    if (!event) {
      return
    }

    options.onServerEvent(event)

    if (event.type === 'error') {
      settleReady?.(new VoiceTransportError('refused'))
    }
  }

  async function openSocket(exchange: VoiceExchange): Promise<void> {
    const answer = await exchange({ type: 'websocket' })

    if (isClosed) {
      throw new VoiceTransportError('closed')
    }

    if (answer.type !== 'websocket') {
      throw new VoiceTransportError('connection-failed')
    }

    const opened = new WebSocket(answer.url, answer.protocols)

    socket = opened
    opened.binaryType = 'arraybuffer'
    opened.addEventListener('message', onMessage)
    opened.addEventListener('close', release)
    opened.addEventListener('open', () => {
      watchSocket()

      for (const event of answer.openingEvents) {
        opened.send(JSON.stringify(event))
      }
    })
  }

  async function connect(exchange: VoiceExchange): Promise<void> {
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
      const started = await startPcmCapture(
        audioContext,
        microphone,
        base64 => send(options.createAudioEvent(base64)),
      )

      if (isClosed) {
        started.stop()

        throw new VoiceTransportError('closed')
      }

      capture = started
      await openSocket(exchange)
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

  async function close(lastEvent?: Record<string, unknown>): Promise<void> {
    if (isClosed || isClosing) {
      return
    }

    isClosing = true
    speaker.muted = true

    if (!lastEvent || !isReady || socket?.readyState !== WebSocket.OPEN) {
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
    player,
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
