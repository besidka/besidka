import type { UIMessage } from 'ai'
import { isExternalSearchToolName } from '~~/server/utils/ai/external-search-cost'

type UiMessagePart = UIMessage['parts'][number]

const TOOL_PART_PREFIX = 'tool-'
const KEPT_OUTPUT_KEYS = ['provider', 'costDollars', 'notice'] as const
const KEPT_RESULT_KEYS = ['title', 'url', 'publishedDate'] as const

export const SEARCH_TEXT_UNAVAILABLE_NOTE = 'The page text of these results '
  + 'is no longer available, only their titles and links. Search again if '
  + 'you need the text. Do not guess what the pages say.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickKeys(
  source: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(keys
    .filter(key => source[key] !== undefined)
    .map(key => [key, source[key]]))
}

/**
 * A stored or streamed part of the Brave or Exa tool. Never a provider's own
 * search, DeepSeek's included, whose terms are not the ones this covers.
 */
export function isExternalSearchToolPart(
  part: unknown,
): part is Record<string, unknown> {
  if (!isRecord(part) || typeof part.type !== 'string') {
    return false
  }

  if (part.type === 'dynamic-tool') {
    return typeof part.toolName === 'string'
      && isExternalSearchToolName(part.toolName)
  }

  return part.type.startsWith(TOOL_PART_PREFIX)
    && isExternalSearchToolName(part.type.slice(TOOL_PART_PREFIX.length))
}

/**
 * The references-only form of a Brave or Exa output: the title, link and
 * published date of each result, plus the provider, the cost and the
 * screening notice. An allowlist, so page text under a field a later version
 * adds never reaches D1 by accident.
 */
export function toSearchReferencesOutput(
  output: unknown,
): Record<string, unknown> {
  const source = isRecord(output) ? output : {}
  const results = Array.isArray(source.results) ? source.results : []

  return {
    results: results
      .filter(isRecord)
      .map(result => pickKeys(result, KEPT_RESULT_KEYS)),
    ...pickKeys(source, KEPT_OUTPUT_KEYS),
  }
}

/**
 * Whether a finished Brave or Exa part still carries text of the pages it
 * found, so there is something to keep for a paused reply.
 */
export function holdsSearchResultText(part: unknown): boolean {
  if (
    !isExternalSearchToolPart(part)
    || part.state !== 'output-available'
    || !isRecord(part.output)
    || !Array.isArray(part.output.results)
  ) {
    return false
  }

  return part.output.results.some((result) => {
    return isRecord(result) && Boolean(result.snippet)
  })
}

/**
 * What the model gets for a search whose page text is gone: the references
 * and a note, so it searches again instead of guessing. A search that found
 * nothing has no text to miss and gets no note. Model-facing only, never
 * stored.
 */
export function toSearchTextUnavailableOutput(
  output: unknown,
): Record<string, unknown> {
  const references = toSearchReferencesOutput(output)

  if ((references.results as unknown[]).length === 0) {
    return references
  }

  return {
    ...references,
    notice: [references.notice, SEARCH_TEXT_UNAVAILABLE_NOTE]
      .filter(Boolean)
      .join(' '),
  }
}

/**
 * Drops the page text of Brave and Exa results before the assistant parts
 * are written to `messages.parts`: the terms of both services forbid keeping
 * it. The part count, type, state, tool call id and input stay, so a resumed
 * reply never shrinks and the sources render as before. Idempotent and pure:
 * the input is never mutated.
 */
export function redactSearchToolPartsForPersistence(
  parts: UIMessage['parts'],
): UIMessage['parts'] {
  return parts.map((part) => {
    if (
      !isExternalSearchToolPart(part)
      || (part as Record<string, unknown>).output === undefined
    ) {
      return part
    }

    return {
      ...(part as Record<string, unknown>),
      output: toSearchReferencesOutput(
        (part as Record<string, unknown>).output,
      ),
    } as unknown as UiMessagePart
  })
}
