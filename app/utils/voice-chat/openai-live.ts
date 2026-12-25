import type {
  VoiceTransport,
  VoiceTransportEvent,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { createWebRtcSession } from '~/utils/voice-chat/webrtc-session'

/** The label that OpenAI expects for the channel with the events. */
const DATA_CHANNEL_LABEL = 'oai-events'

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
        usage: {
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

export function createOpenAiLiveTransport(
  options: VoiceTransportOptions,
): VoiceTransport {
  let eventCount = 0

  const session = createWebRtcSession({
    ...options,
    channelLabel: DATA_CHANNEL_LABEL,
    isReadyWhenOpen: false,
    onServerEvent(serverEvent) {
      const event = parseOpenAiLiveEvent(serverEvent)

      if (event?.type === 'ready') {
        session.markReady()
      } else if (event) {
        options.onEvent(event)
      }

      if (serverEvent.type === 'session.closed') {
        session.confirmClosed()
      }
    },
  })

  function withId(event: Record<string, unknown>): Record<string, unknown> {
    eventCount += 1

    return { event_id: `besidka_${eventCount}`, ...event }
  }

  function speak(questionId: string, text: string): void {
    session.send(withId({
      type: 'session.commentary.append',
      delegation_id: questionId,
      content: text,
    }))
  }

  return {
    connect: session.connect,
    speak,
    announce: speak,
    /** GPT-Live drops its own speech when the user interrupts it. */
    dropSpeech() {},
    inform(questionId, text) {
      session.send(withId({
        type: 'session.thinking.append',
        delegation_id: questionId,
        content: text,
      }))
    },
    setMuted(isMuted) {
      session.setMicrophoneMuted(isMuted)
      session.send(withId({
        type: isMuted
          ? 'session.input_audio.mute'
          : 'session.input_audio.unmute',
      }))
    },
    close: () => session.close(withId({ type: 'session.close' })),
  }
}
