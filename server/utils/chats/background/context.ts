import type { RequestEvent } from 'nuxt/server'

/**
 * Set only by the internal background step, on the event of the chat request
 * that it runs for the user. A request from outside cannot set it.
 */
export interface ChatBackgroundRound {
  /** The row in `chat_background_runs`. */
  id: string
  /** Runs of this reply that ended, so their lease does not block a round. */
  endedRunIds: string[]
  costLimitUsd: number
  /** What the background part has spent, or null without a known price. */
  spentUsd: number | null
  /** Written by the chat route when the reply is stored. */
  outcome?: { isFailed: boolean }
}

declare module 'h3' {
  interface H3EventContext {
    chatBackgroundRound?: ChatBackgroundRound
  }
}

export function readBackgroundRound(
  event: Pick<RequestEvent, 'context'>,
): ChatBackgroundRound | null {
  const context = event.context as {
    chatBackgroundRound?: ChatBackgroundRound
  } | undefined

  return context?.chatBackgroundRound ?? null
}
