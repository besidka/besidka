import type { UIMessage } from 'ai'
import { estimateMemoryTokens } from '#shared/utils/memory-tokens'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'

export const VOICE_CHAT_SEED_MAX_MESSAGES = 20

export const VOICE_CHAT_SEED_MAX_TOKENS = 4_000

export const VOICE_CHAT_SEED_MAX_MESSAGE_CHARACTERS = 2_000

export interface VoiceChatSeedMessage {
  role: 'user' | 'assistant'
  text: string
}

function readMessageText(parts: UIMessage['parts']): string {
  return joinSplitAnswerText(parts)
    .map(part => part.type === 'text' ? part.text : '')
    .filter(text => text.trim().length > 0)
    .join('\n\n')
    .trim()
}

/**
 * The end of the chat as plain text, oldest first, so the voice model knows
 * what the talk is about. Only text parts of user and assistant messages go
 * out: no files, tool results, reasoning, memory or project instructions.
 * The newest messages win when the budget runs out.
 */
export function buildVoiceChatSeed(
  messages: ReadonlyArray<{ role: string, parts: UIMessage['parts'] }>,
): VoiceChatSeedMessage[] {
  const seed: VoiceChatSeedMessage[] = []
  let remainingTokens = VOICE_CHAT_SEED_MAX_TOKENS

  for (const message of [...messages].reverse()) {
    if (seed.length >= VOICE_CHAT_SEED_MAX_MESSAGES) {
      break
    }

    if (message.role !== 'user' && message.role !== 'assistant') {
      continue
    }

    const text = readMessageText(message.parts)

    if (!text) {
      continue
    }

    const characters = Array.from(text)
    const seedText = characters.length > VOICE_CHAT_SEED_MAX_MESSAGE_CHARACTERS
      ? `${characters
        .slice(0, VOICE_CHAT_SEED_MAX_MESSAGE_CHARACTERS)
        .join('')}...`
      : text
    const tokens = estimateMemoryTokens(seedText, 'openai')

    if (tokens > remainingTokens) {
      break
    }

    remainingTokens -= tokens
    seed.unshift({ role: message.role, text: seedText })
  }

  return seed
}
