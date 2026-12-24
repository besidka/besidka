import type { UIMessage } from 'ai'
import type { ModelContextOmittedFile } from '#shared/types/model-context.d'

/**
 * The share of the room for history that one cut frees. A cut at exactly the
 * limit would move on every send and break the provider's prompt cache each
 * time; with a block it stays where it is until the next block is full.
 */
const HISTORY_CUT_SHARE = 0.25

/** The most of a context window that is kept free for the reply. */
const MAX_OUTPUT_SHARE = 0.25

/**
 * Room for what the estimate misses: tool schemas count only a flat number,
 * and JSON has more tokens than prose of the same length. A chat that is cut
 * a little early still works, one that is cut too late fails on every send.
 */
const ESTIMATE_MARGIN_SHARE = 0.1

export const OMITTED_HISTORY_NOTE = [
  '(The earlier part of this chat is left out, because it does not fit the',
  'context window of this model. If you need something from it, say so and ask',
  'the user.)',
].join(' ')

export interface HistoryBudgetInput {
  messages: UIMessage[]
  contextWindow: number | null | undefined
  reservedOutputTokens: number
  /** What every send has: instructions, artifacts, tools and knowledge. */
  otherTokens: number
  /**
   * What only some sends have: the paused reply of a continuation. The
   * regular cut ignores it and only as many more turns go as it needs, so the
   * cut does not jump and lose the prompt cache. Never count here what stays
   * for many sends: near the limit the cut would move on each of them.
   */
  extraTokens?: number
  estimateTokens: (messages: UIMessage[]) => number
}

export interface HistoryBudgetResult {
  messages: UIMessage[]
  omittedMessages: number
  omittedTokens: number
}

/**
 * The window a send can plan with. The context length of some models counts
 * the output too, and their input has a lower limit of its own (GPT-5.4 Mini:
 * 400,000 and 272,000). The reply reserve is added back, because every budget
 * takes it from the window again.
 */
export function resolvePlanningWindow(input: {
  contextWindow: number | null | undefined
  maxInputTokens: number | null | undefined
  reservedOutputTokens: number
}): number | null | undefined {
  if (!input.contextWindow || !input.maxInputTokens) {
    return input.contextWindow
  }

  return Math.min(
    input.contextWindow,
    input.maxInputTokens + input.reservedOutputTokens,
  )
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
    (contextWindow - outputTokens) * (1 - ESTIMATE_MARGIN_SHARE)
    - input.otherTokens,
  )
  const total = turnTokens.reduce((sum, tokens) => sum + tokens, 0)
  const block = Math.max(1, available * HISTORY_CUT_SHARE)
  const target = Math.max(
    Math.ceil((total - available) / block) * block,
    total + (input.extraTokens ?? 0) - available,
  )
  let omittedTurns = 0
  let omittedTokens = 0

  while (omittedTurns < turns.length - 1 && omittedTokens < target) {
    omittedTokens += turnTokens[omittedTurns]!
    omittedTurns++
  }

  if (omittedTurns === 0) {
    return everything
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

/**
 * The files that went away with the turns the cut left out, for the notice
 * the user sees. `modelContextMessages` still has them as file parts, before
 * their conversion for the model.
 */
export function listFilesOfOmittedHistory(input: {
  modelContextMessages: UIMessage[]
  messagesForAI: UIMessage[]
  historyForModel: UIMessage[]
}): ModelContextOmittedFile[] {
  const keptIds = new Set(input.historyForModel.map(message => message.id))
  const omittedIds = new Set(input.messagesForAI
    .filter(message => !keptIds.has(message.id))
    .map(message => message.id))

  return input.modelContextMessages
    .filter(message => omittedIds.has(message.id))
    .flatMap(message => message.parts)
    .filter(part => part.type === 'file')
    .map((file) => {
      return {
        filename: file.filename?.trim() || undefined,
        mediaType: file.mediaType,
        reason: 'outside-window',
      }
    })
}
