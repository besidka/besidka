import type { ComputedRef } from 'vue'
import type {
  VoiceChatEndReason,
  VoiceChatRouteId,
} from '#shared/utils/voice-chat'
import type { ReadAloudRouteId } from '#shared/utils/read-aloud'
import type { VoiceInputRouteId } from '#shared/utils/voice-input'
import type { VoiceLocalTurn } from '~/utils/voice-chat/bridge'
import type { VoiceCallState } from '~/utils/voice-chat/call'

export interface VoiceCallSavedTurn extends VoiceLocalTurn {
  userMessageId: string
  assistantMessageId: string
}

/** The reply to the last question, as the voice needs it. */
export interface VoiceCallReply {
  phase: 'running' | 'approval' | 'done' | 'failed'
  /** All text of the reply, without error cards. */
  text: string
}

/** What the chat model does while the user waits, without any content. */
export interface VoiceReplyProgress {
  /** Goes on after "Now:", such as "searching the web". */
  step: string
  /** Counts such as "web pages found: 12". */
  facts: string[]
}

/**
 * What the page of a chat offers to a call. `slug` is null on the new chat
 * page, where the first question creates the chat.
 */
export interface VoiceCallChat {
  slug: string | null
  reply: ComputedRef<VoiceCallReply> | null
  /** Reads all parts of the reply, so ask only when it is needed. */
  readProgress: (() => VoiceReplyProgress) | null
  lastUserMessageId: () => string | null
  /**
   * Resolves when the question is on its way; throws when it is not. The new
   * chat page names the chat it created before it opens it.
   */
  ask: (
    question: string,
    callId: string,
    onChatCreated?: (slug: string) => void,
  ) => Promise<void>
  stop: () => void | Promise<void>
  /** Shows small talk that the server has just saved. */
  showTurns: (turns: VoiceCallSavedTurn[]) => Promise<void>
}

export type VoiceCallStatus = 'idle' | VoiceCallState

export interface VoiceCallNoticeModel {
  route: VoiceChatRouteId
  providerName: string
}

export type VoiceCallNotice
  = | { kind: 'first-use', recipients: string, dataNote?: string }
    /** No live voice model: `speech` is null when the device speaks. */
    | {
      kind: 'first-use-chained'
      dictation: string
      speech: string | null
      dataNote: string
    }
    /** Dictation works with some key, but no model is picked. */
    | { kind: 'pick-dictation' }
    | { kind: 'no-speech-key', route: ReadAloudRouteId, providerName: string }
    | { kind: 'no-device-voice' }
    /** Without a model, no provider is picked and any of them will do. */
    | {
      kind: 'no-key'
      model: VoiceCallNoticeModel | null
      /** A key that only works for dictation is enough as well. */
      isDictationKeyEnough?: boolean
    }
    /** The saved key works only with a model that the user has to pick. */
    | { kind: 'pick-model', modelName: string, providerName: string }
    | { kind: 'denied' }
    | { kind: 'unavailable' }
    | { kind: 'busy' }
    | { kind: 'ended', reason: VoiceChatEndReason }
    | {
      kind: 'failed'
      message: string
      fix: string
      /** Set when the key is the problem: whose key it is. */
      keyProvider: VoiceChatRouteId | VoiceInputRouteId | ReadAloudRouteId
        | null
    }
