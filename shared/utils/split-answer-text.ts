import { parsePersistedChatFailureNotice } from '#shared/utils/chat-failure-text'

interface TextPiece {
  type: 'text'
  text: string
  state?: unknown
  providerMetadata?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isAnswerText(part: unknown): part is TextPiece {
  return isRecord(part)
    && part.type === 'text'
    && typeof part.text === 'string'
    && part.error === undefined
    && !parsePersistedChatFailureNotice(part.text)
}

function isSourcePart(part: unknown): boolean {
  return isRecord(part)
    && (part.type === 'source-url' || part.type === 'source-document')
}

function hasCitations(part: TextPiece): boolean {
  if (!isRecord(part.providerMetadata)) {
    return false
  }

  const { anthropic } = part.providerMetadata

  return isRecord(anthropic)
    && Array.isArray(anthropic.citations)
    && anthropic.citations.length > 0
}

/**
 * Claude names the sources of a text only when that text ends, so a text that
 * is still being written has no metadata yet. Other providers mark a separate
 * message from its start.
 */
function isOpenPiece(part: TextPiece): boolean {
  return part.state === 'streaming' && part.providerMetadata === undefined
}

/**
 * Claude cuts an answer with web search into a new text part before and after
 * every cited phrase, also in the middle of a sentence or a list item. This
 * puts such neighbors back together exactly as they were written, so Markdown,
 * a copy or a voice gets one text. Sources between two pieces stay after them.
 *
 * Any other part between two texts (a tool call, reasoning, a new step) keeps
 * them apart, so call this before such parts are filtered out. The joined part
 * has no citations of its own: they belong to one phrase only. Returns the
 * same array when there is nothing to join. See `docs/chats/split-answers.md`.
 */
export function joinSplitAnswerText<Part>(parts: Part[]): Part[] {
  const joined: Part[] = []
  let textIndex = -1
  let previousPiece: TextPiece | null = null

  for (const part of parts) {
    if (isSourcePart(part)) {
      joined.push(part)

      continue
    }

    if (!isAnswerText(part)) {
      joined.push(part)
      previousPiece = null

      continue
    }

    const isContinuation = previousPiece !== null
      && (hasCitations(previousPiece)
        || hasCitations(part)
        || isOpenPiece(part))

    previousPiece = part

    if (!isContinuation) {
      textIndex = joined.push(part) - 1

      continue
    }

    const start = joined[textIndex] as TextPiece

    joined[textIndex] = {
      type: 'text',
      text: start.text + part.text,
      ...(part.state === undefined ? {} : { state: part.state }),
    } as Part
  }

  return joined.length === parts.length ? parts : joined
}

/**
 * Puts a text that was cut while it was being written back into the text
 * before it. Such a piece never gets its citations, so after a save it would
 * look like a separate text. Call this before the open text is marked done.
 * A piece after a cited text stays, because that text already joins it, and
 * its citations must not cover the cut piece too.
 */
export function mergeCutAnswerText<Part>(parts: Part[]): Part[] {
  const cutIndex = parts.findLastIndex((part) => {
    return isAnswerText(part) && isOpenPiece(part)
  })
  const previousIndex = parts.findLastIndex((part, index) => {
    return index < cutIndex && !isSourcePart(part)
  })
  const cutPiece = parts[cutIndex]
  const previousPiece = parts[previousIndex]

  if (
    !isAnswerText(cutPiece)
    || !isAnswerText(previousPiece)
    || hasCitations(previousPiece)
  ) {
    return parts
  }

  return parts.flatMap((part, index) => {
    if (index === cutIndex) {
      return []
    }

    return index === previousIndex
      ? { ...part, text: previousPiece.text + cutPiece.text }
      : part
  })
}
