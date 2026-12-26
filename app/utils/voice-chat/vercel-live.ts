import {
  createLiveControls,
  handleLiveEvent,
} from '~/utils/voice-chat/openai-live'
import { decodePcm, isSilentPcm } from '~/utils/voice-chat/pcm'
import { createSilenceWatch } from '~/utils/voice-chat/silence-watch'
import type {
  VoiceTransport,
  VoiceTransportEvent,
  VoiceTransportOptions,
} from '~/utils/voice-chat/transport'
import { createWebSocketSession } from '~/utils/voice-chat/websocket-session'

/** More waiting sound than this makes the voice answer late. */
const MAX_WAITING_SECONDS = 0.5

const SPEECH_EVENTS: VoiceTransportEvent['type'][] = [
  'user-text',
  'voice-text',
  'question',
]

/**
 * GPT-Live through the user's Vercel AI Gateway (BES-711). The events are
 * those of OpenAI; only the sound goes through the socket. It comes in real
 * time and without a break, so after a network delay the pauses in it are
 * left out until the voice is in time again.
 */
export function createVercelLiveTransport(
  options: VoiceTransportOptions,
): VoiceTransport {
  let isAnswerDue = false

  const silence = createSilenceWatch({
    onEvent: options.onEvent,
    isAnswerDue: () => isAnswerDue,
  })

  const session = createWebSocketSession({
    ...options,
    createAudioEvent: audio => ({ type: 'session.input_audio.append', audio }),
    onEvent,
    onServerEvent(event) {
      if (event.type === 'session.output_audio.delta') {
        playSound(event.delta)

        return
      }

      handleLiveEvent(event, session, onEvent)
    },
  })
  const controls = createLiveControls(session)

  function onEvent(event: VoiceTransportEvent): void {
    if (event.type === 'ready' || SPEECH_EVENTS.includes(event.type)) {
      silence.restart()
    }

    if (event.type === 'question') {
      isAnswerDue = true
    }

    if (event.type === 'closed') {
      silence.stop()
    }

    options.onEvent(event)
  }

  function playSound(delta: unknown): void {
    const samples = decodePcm(typeof delta === 'string' ? delta : '')
    const isLate = session.player.getWaitingSeconds() > MAX_WAITING_SECONDS

    if (!isLate || !isSilentPcm(samples)) {
      session.player.play(samples)
    }
  }

  return {
    connect: session.connect,
    ...controls,
    speak(questionId, text) {
      isAnswerDue = false
      controls.speak(questionId, text)
    },
    announce(questionId, instruction, noticeId) {
      isAnswerDue = false
      controls.announce(questionId, instruction, noticeId)
    },
    dropSpeech() {
      isAnswerDue = false
    },
  }
}
