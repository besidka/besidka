import type { UIMessage } from 'ai'

/**
 * The share of the room for history that one cut frees. A cut at exactly the
 * limit would move on every send and break the provider's prompt cache each
 * time; with a block it stays where it is until the next block is full.
 */
const HISTORY_CUT_SHARE = 0.25

/** The most of a context window that is kept free for the reply. */
const MAX_OUTPUT_SHARE = 0.25

export const OMITTED_HISTORY_NOTE = [
  '(The earlier part of this chat is left out, because it does not fit the',
  'context window of this model. If you need something from it, say so and ask',
  'the user.)',
].join(' ')

export interface HistoryBudgetInput {
  messages: UIMessage[]
  contextWindow: number | null | undefined
  reservedOutputTokens: number
  /** Instructions, tools, knowledge and the paused reply of a continuation. */
  otherTokens: number
  estimateTokens: (messages: UIMessage[]) => number
}

export interface HistoryBudgetResult {
  messages: UIMessage[]
  omittedMessages: number
  omittedTokens: number
}

/** Groups messages into turns: a user message and the replies after it. */
function groupTurns(messages: UIMessage[]): UIMessage[][] {
  const turns: UIMessage[][] = []

  for (const message of messages) {
    const turn = turns.at(-1)

    if (message.role === 'user' || !turn) {
      turns.push([message])

      continue
    }

    turn.push(message)
  }

  return turns
}

/**
 * Leaves out the oldest turns when a chat no longer fits the context window
 * of the model, which would otherwise fail the send (BES-221). Whole turns go
 * and the newest one always stays. The first turn that is left starts with a
 * note, so the model does not act as if the chat began there. The stored chat
 * never changes. With an unknown context window nothing is left out, and the
 * same array comes back when everything fits.
 */
export function fitHistoryToContextWindow(
  input: HistoryBudgetInput,
): HistoryBudgetResult {
  const { messages, contextWindow } = input
  const everything = { messages, omittedMessages: 0, omittedTokens: 0 }

  if (!contextWindow || contextWindow <= 0) {
    return everything
  }

  const turns = groupTurns(messages)
  const turnTokens = turns.map(turn => input.estimateTokens(turn))
  const outputTokens = Math.min(
    input.reservedOutputTokens,
    contextWindow * MAX_OUTPUT_SHARE,
  )
  const available = Math.max(
    0,
    contextWindow - outputTokens - input.otherTokens,
  )
  const total = turnTokens.reduce((sum, tokens) => sum + tokens, 0)

  if (total <= available || turns.length < 2) {
    return everything
  }

  const block = Math.max(1, available * HISTORY_CUT_SHARE)
  const target = Math.ceil((total - available) / block) * block
  let omittedTurns = 0
  let omittedTokens = 0

  while (omittedTurns < turns.length - 1 && omittedTokens < target) {
    omittedTokens += turnTokens[omittedTurns]!
    omittedTurns++
  }

  const [first, ...rest] = turns.slice(omittedTurns).flat()

  return {
    messages: [
      {
        ...first!,
        parts: [{ type: 'text', text: OMITTED_HISTORY_NOTE }, ...first!.parts],
      },
      ...rest,
    ],
    omittedMessages: messages.length - rest.length - 1,
    omittedTokens,
  }
}
