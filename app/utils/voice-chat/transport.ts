import type {
  VoiceCallAnswer,
  VoiceCallOffer,
  VoiceCallUsage,
} from '#shared/types/voice-chat.d'
import type { VoiceTranscriptDelta } from '~/utils/voice-chat/bridge'

/**
 * What the voice says: the answer of the chat model, a word while the user
 * waits, or anything else, such as a reply to a "thank you".
 */
export type VoiceTextKind = 'answer' | 'filler' | 'talk'

/** The two services of a voice chat without a live voice model. */
export type VoiceCallService = 'dictation' | 'read-aloud'

/** `approval`: the reply waits for a tap on the screen. */
export type VoiceReplyState = 'running' | 'approval' | 'done'

/** What the voice tells the user besides the answer. */
export type VoiceNoticeId
  = 'approval' | 'failed' | 'onScreen' | 'silent' | 'unheard'

export type VoiceTransportEvent
  = | { type: 'ready' }
    | { type: 'user-text', delta: VoiceTranscriptDelta }
    /** GPT-Live does not say which of its texts it speaks: no `kind`. */
    | { type: 'voice-text', delta: VoiceTranscriptDelta, kind?: VoiceTextKind }
    /**
     * The voice model needs the chat model. `text` is its own version of the
     * question; the words of the user go first. GPT-Live sends none.
     */
    | { type: 'question', id: string, offsetMs: number, text?: string }
    | { type: 'usage', usage: VoiceCallUsage }
    /** The session waits for speech at the lower price. */
    | { type: 'standby' }
    | { type: 'active' }
    | { type: 'error', code: string }
    /** The user said "stop" and nothing else: the same as the button. */
    | { type: 'stop-asked' }
    /** USD that one request of the call cost, where each has its own. */
    | { type: 'spent', cost: number }
    /** A request of the call was refused for good, so the call cannot go on. */
    | { type: 'failed', service: VoiceCallService, exception: unknown }
    /** No more events follow. `lost` means that nobody asked for the end. */
    | { type: 'closed', isLost: boolean }

export interface VoiceTransportOptions {
  /** Audio of the user's microphone. The transport does not stop it. */
  microphone: MediaStream
  /** An element that a tap of the user has already unlocked. */
  speaker: HTMLAudioElement
  /** Started by the same tap. Only a connection over a socket plays in it. */
  audioContext: AudioContext
  onEvent: (event: VoiceTransportEvent) => void
}

/** Trades our offer for the provider's answer on our server. */
export type VoiceExchange = (offer: VoiceCallOffer) => Promise<VoiceCallAnswer>

/**
 * The connection under a transport. It carries the sound and the JSON events
 * of any provider and knows none of them.
 */
export interface VoiceConnection {
  connect: (exchange: VoiceExchange) => Promise<void>
  markReady: () => void
  send: (event: Record<string, unknown>) => void
  setMicrophoneMuted: (isMuted: boolean) => void
  /** The provider confirmed the end: closes at once, and not as lost. */
  confirmClosed: () => void
  /**
   * Sends the last event and waits a moment for the confirmation. Without an
   * event it closes at once.
   */
  close: (lastEvent?: Record<string, unknown>) => Promise<void>
}

/**
 * One live voice session with a provider (BES-702). Every provider fits the
 * same shape, so the call and the screen never name one.
 */
export interface VoiceTransport {
  connect: (exchange: VoiceExchange) => Promise<void>
  /** Gives a text to be spoken, as a part of the answer to a question. */
  speak: (questionId: string, text: string) => void
  /**
   * Asks the voice to tell the user something in its own words. A voice that
   * only reads texts has a sentence of its own for the `noticeId`.
   */
  announce: (
    questionId: string,
    instruction: string,
    noticeId: VoiceNoticeId,
  ) => void
  /**
   * Asks the voice for a word while the user waits. It is no part of the
   * answer: the answer goes first, and an interruption drops only this.
   */
  fill: (questionId: string, instruction: string) => void
  /** Forgets the texts of this answer that the voice has not started yet. */
  dropSpeech: (questionId: string) => void
  /**
   * The user wants silence now. Only where the app itself makes the voice:
   * each more sentence would cost money.
   */
  stopSpeaking?: () => void
  /**
   * Where the reply of the chat model is. Only where the app itself decides
   * what is a question: a "yes" while the reply is not done is none.
   */
  setReplyState?: (state: VoiceReplyState) => void
  /** Gives a fact that the voice may use later but does not say now. */
  inform: (questionId: string | null, text: string) => void
  setMuted: (isMuted: boolean) => void
  /** Ends the session and waits a moment for the final seconds. */
  close: () => Promise<void>
}

/** Thrown when the browser and the provider cannot reach each other. */
export class VoiceTransportError extends Error {
  constructor(
    readonly code: 'timeout' | 'connection-failed' | 'closed' | 'refused',
  ) {
    super(`Voice connection failed: ${code}`)
    this.name = 'VoiceTransportError'
  }
}
