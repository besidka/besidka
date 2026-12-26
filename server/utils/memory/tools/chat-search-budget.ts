import { createError } from 'evlog'
import { CHAT_SEARCH_MAX_CALLS_PER_TURN } from '~~/server/utils/memory/tools/constants'
import type { ApprovalState } from '~~/server/utils/tool-approval/state'

export const CHAT_SEARCH_LIMIT_MESSAGE = 'Lookup limit for this message '
  + 'reached (chat history and memory tools); answer from the results already '
  + 'gathered.'

export interface ChatSearchBudget {
  maxCalls: number
  usedCalls: number
  readonly untrustedResultSeen: boolean
}

/**
 * One budget is created per chat request and shared by `search_chats`,
 * `read_chat` and the memory tools, so a single model step that fans out
 * parallel calls cannot multiply the D1 reads. `untrustedResultSeen` locks
 * `memory_write` and `memory_forget` for the rest of the request. It is not
 * stored: it reads the taint of the send's approval state, which records
 * untrusted content whether tool approvals are on or off, so the lock and
 * the approval policy share one source (BES-556). Create the budget per
 * request, never at module scope: a module-level counter would leak across
 * requests on a reused Worker isolate.
 */
export function createChatSearchBudget(
  state: Pick<ApprovalState, 'taint'>,
  maxCalls: number = CHAT_SEARCH_MAX_CALLS_PER_TURN,
): ChatSearchBudget {
  return {
    maxCalls,
    usedCalls: 0,
    get untrustedResultSeen() {
      return state.taint.size > 0
    },
  }
}

/**
 * Spends one call from the budget, or throws before any database access.
 * The throw inside a tool `execute()` becomes a `tool-error` part, not a
 * stream failure, so the model reads `message` and answers from the results
 * it already has.
 */
export function consumeChatSearchCall(budget: ChatSearchBudget) {
  if (budget.usedCalls >= budget.maxCalls) {
    throw createError({
      message: CHAT_SEARCH_LIMIT_MESSAGE,
      status: 429,
      why: `This message already used ${budget.maxCalls} lookup calls.`,
      fix: 'Answer from the results already gathered.',
    })
  }

  budget.usedCalls += 1
}
