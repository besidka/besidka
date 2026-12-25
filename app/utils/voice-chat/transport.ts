import type { VoiceCallSeconds } from '#shared/types/voice-chat.d'
import type { VoiceTranscriptDelta } from '~/utils/voice-chat/bridge'

export type VoiceTransportEvent
  = | { type: 'ready' }
    | { type: 'user-text', delta: VoiceTranscriptDelta }
    | { type: 'voice-text', delta: VoiceTranscriptDelta }
    /** The voice model needs the chat model. Carries no text. */
    | { type: 'question', id: string, offsetMs: number }
    | { type: 'usage', seconds: VoiceCallSeconds }
    /** The session waits for speech at the lower price. */
    | { type: 'standby' }
    | { type: 'active' }
    | { type: 'error', code: string }
    /** No more events follow. `lost` means that nobody asked for the end. */
    | { type: 'closed', isLost: boolean }

export interface VoiceTransportOptions {
  /** Audio of the user's microphone. The transport does not stop it. */
  microphone: MediaStream
  /** An element that a tap of the user has already unlocked. */
  speaker: HTMLAudioElement
  onEvent: (event: VoiceTransportEvent) => void
}

/**
 * One live voice session with a provider (BES-702). GPT-Live is the first;
 * Gemini Live (BES-703) and the turn-based chain (BES-704) fit the same
 * shape, so the call and the screen never name a provider.
 */
export interface VoiceTransport {
  /** `exchange` trades our offer for the provider's answer on our server. */
  connect: (exchange: (offer: string) => Promise<string>) => Promise<void>
  /** Gives a text to be spoken, as a part of the answer to a question. */
  speak: (questionId: string, text: string) => void
  /** Gives a fact that the voice may use later but does not say now. */
  inform: (questionId: string | null, text: string) => void
  setMuted: (isMuted: boolean) => void
  /** Ends the session and waits a moment for the final seconds. */
  close: () => Promise<void>
}

/** Thrown when the browser and the provider cannot reach each other. */
export class VoiceTransportError extends Error {
  constructor(readonly code: 'timeout' | 'connection-failed' | 'closed') {
    super(`Voice connection failed: ${code}`)
    this.name = 'VoiceTransportError'
  }
}
