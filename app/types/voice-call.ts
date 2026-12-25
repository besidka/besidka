import type { ComputedRef } from 'vue'
import type { VoiceChatEndReason } from '#shared/utils/voice-chat'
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

/**
 * What the page of a chat offers to a call. `slug` is null on the new chat
 * page, where the first question creates the chat.
 */
export interface VoiceCallChat {
  slug: string | null
  reply: ComputedRef<VoiceCallReply> | null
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

export type VoiceCallNotice
  = | { kind: 'first-use', providerName: string }
    | { kind: 'no-key' }
    | { kind: 'denied' }
    | { kind: 'unavailable' }
    | { kind: 'busy' }
    | { kind: 'ended', reason: VoiceChatEndReason }
    | { kind: 'failed', message: string, fix: string, isKeyProblem: boolean }
