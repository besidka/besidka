import type { MessageReadAloud } from '#shared/types/read-aloud.d'
import type { ReadAloudRouteId } from '#shared/utils/read-aloud'

export type ReadAloudStatus = 'idle' | 'loading' | 'playing' | 'paused'

/** The saved reply that the user wants to hear. */
export interface ReadAloudRequest {
  chatSlug: string
  messageId: string
  parts: unknown
  /** What the loaded chat says about earlier readings of this reply. */
  saved?: MessageReadAloud
  /** Where to go on after a notice stopped a running reading. */
  fromPiece?: number
}

export type ReadAloudNotice
  = | {
    kind: 'first-use'
    /** The model that the text is about, and who the user agrees to. */
    modelId: string
    recipientId: string
    recipients: string
    keyProviderId: string
    price: string
    dataNote?: string
  }
  | { kind: 'no-key', providerName: string, route: ReadAloudRouteId }
  | { kind: 'no-device-voice' }
  | { kind: 'nothing-to-read' }
  /** Dictation or a voice chat would hear the voice. */
  | { kind: 'microphone-on' }
  | {
    kind: 'failed'
    message: string
    fix: string
    /** Set when the key is the problem: whose key it is. */
    keyRoute: ReadAloudRouteId | null
  }
