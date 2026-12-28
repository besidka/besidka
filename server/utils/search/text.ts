import type { UIMessage } from 'ai'
import { isBuiltinCommandMessage } from '#shared/utils/builtin-commands'
import { parsePersistedChatFailureNotice } from '#shared/utils/chat-failure-text'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'

export const SEARCH_APOSTROPHE = 'ʼ'
export const MAX_INDEXED_BODY_LENGTH = 20000

const APOSTROPHE_VARIANTS = /['’`´]/g
const WHITESPACE_RUN = /\s+/g
const SNIPPET_SENTINEL_CHARS = /[]/g

// Pre-normalization NFC can slightly change string length, so the raw
// input is capped to a generous multiple of the final length before the
// (relatively expensive) normalization pass runs, guaranteeing bounded
// CPU work regardless of input size.
const PRE_NORMALIZE_LENGTH_MULTIPLIER = 2

/**
 * Extracts only `type === 'text'` parts, mirroring toMessageText() in
 * server/utils/projects/memory.ts. Tool calls, reasoning, file refs and
 * step-start parts are excluded on purpose. A persisted synthetic failure
 * notice (empty-answer, oversized-response, or image-generation — see
 * `parsePersistedChatFailureNotice`) is excluded too, so it never becomes
 * searchable content: it is not something the user wrote or asked for, and
 * indexing it would surface the same boilerplate notice across every failed
 * turn. The messages of a built-in command (the user's `/cost` and the report
 * Besidka wrote back) index as an empty body: the `search_chats` tool hands
 * snippets to a model, and a report must never reach one. The empty row is
 * still written, so the sweeper does not pick the message up again.
 */
export function extractMessageSearchText(parts: unknown): string {
  if (!Array.isArray(parts) || isBuiltinCommandMessage({ parts })) {
    return ''
  }

  const values: string[] = []

  for (const part of joinSplitAnswerText(parts as UIMessage['parts'])) {
    if (part?.type !== 'text' || typeof part.text !== 'string') {
      continue
    }

    const text = part.text.trim()

    if (!text || parsePersistedChatFailureNotice(part.text)) {
      continue
    }

    values.push(text)
  }

  const rawBody = values.join('\n').slice(
    0,
    MAX_INDEXED_BODY_LENGTH * PRE_NORMALIZE_LENGTH_MULTIPLIER,
  )
  const body = normalizeSearchText(rawBody)

  return body.slice(0, MAX_INDEXED_BODY_LENGTH)
}

/**
 * NFC-normalizes, canonicalizes every apostrophe variant (U+0027, U+2019,
 * U+0060, U+00B4) to U+02BC, strips the private-use-area FTS5 snippet
 * sentinels (U+E000/U+E001) so message content can never inject fake
 * highlight boundaries into a `snippet()` result, and collapses
 * whitespace. Applied identically at index-write time and at query time.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFC')
    .replace(APOSTROPHE_VARIANTS, SEARCH_APOSTROPHE)
    .replace(SNIPPET_SENTINEL_CHARS, '')
    .replace(WHITESPACE_RUN, ' ')
    .trim()
}
