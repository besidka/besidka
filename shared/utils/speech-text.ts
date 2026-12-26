/**
 * Cuts the streamed Markdown reply of the chat model into pieces the voice
 * can speak (BES-702, BES-704). Code, tables, images and addresses stay on the
 * screen. Pieces end at a sentence, so the voice starts early and never
 * stops in the middle of a word.
 */

/**
 * One spoken append may hold 500 tokens. Latin and Cyrillic text of this
 * length stays far below that. Scripts with a token or more for each
 * character get the shorter limit.
 */
const MAX_PIECE_CHARACTERS = 600

const MAX_DENSE_PIECE_CHARACTERS = 200

const DENSE_SCRIPT = /[^\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]/u

/** A shorter first piece makes the voice start sooner. */
const MIN_PIECE_CHARACTERS = 24

const FENCE = /^\s*(?:(?:[-*+]|\d+[.)]|>)\s+)*(```|~~~)/

const TABLE_ROW = /^\s*\|.*\|?\s*$/

const RULE = /^\s*(?:[-*_]\s*){3,}$/

const SENTENCE_END = /[.!?…]["'»”)\]]*(?=\s)|[。！？]["'»”」』）)\]]*/g

/** A number, an initial or a short form before the dot ends no sentence. */
const FALSE_SENTENCE_END = /(?:^|[\s(])(?:\p{L}|\d+|e\.g|i\.e|etc|Mr|Mrs|Dr|vs|т\.\s?д|напр|див|вул|рр?|грн)\.$/u

function toSpokenLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\^?\d+\]/g, '')
    .replace(/<?https?:\/\/[^\s>)]+>?/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?)+/, '')
    .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[^\p{L}\p{N}])[*_](?=\S)|(?<=\S)[*_](?=[^\p{L}\p{N}]|$)/gu, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** A script with a token or more for each character, such as Chinese. */
export function isDenseText(text: string): boolean {
  return DENSE_SCRIPT.test(text.slice(0, MAX_PIECE_CHARACTERS))
}

function getMaxPieceCharacters(text: string): number {
  return isDenseText(text)
    ? MAX_DENSE_PIECE_CHARACTERS
    : MAX_PIECE_CHARACTERS
}

function findSentenceEnd(text: string): number {
  const maxCharacters = getMaxPieceCharacters(text)
  let end = -1

  for (const match of text.matchAll(SENTENCE_END)) {
    const candidate = match.index + match[0].length

    if (candidate > maxCharacters) {
      break
    }

    if (FALSE_SENTENCE_END.test(text.slice(0, candidate))) {
      continue
    }

    end = candidate

    if (end >= MIN_PIECE_CHARACTERS) {
      return end
    }
  }

  return end >= MIN_PIECE_CHARACTERS ? end : -1
}

function findForcedEnd(text: string): number {
  const maxCharacters = getMaxPieceCharacters(text)

  if (text.length <= maxCharacters) {
    return -1
  }

  const space = text.lastIndexOf(' ', maxCharacters)

  return space > 0 ? space : maxCharacters
}

export function createSpeechText() {
  let pendingLine = ''
  let speakable = ''
  let isInFence = false
  let hasSkippedContent = false

  function addLine(line: string): void {
    if (FENCE.test(line)) {
      isInFence = !isInFence
      hasSkippedContent = true

      return
    }

    if (isInFence) {
      return
    }

    if (TABLE_ROW.test(line)) {
      hasSkippedContent = true

      return
    }

    const spoken = RULE.test(line) ? '' : toSpokenLine(line)

    if (!spoken) {
      return
    }

    const separator = speakable && !/\s$/.test(speakable) ? ' ' : ''
    const ending = /[.!?…:;,。！？]["'»”)\]]*$/.test(spoken) ? ' ' : '. '

    speakable += `${separator}${spoken}${ending}`
  }

  function takePieces(isFinal: boolean): string[] {
    const pieces: string[] = []

    while (speakable.trim()) {
      const sentenceEnd = findSentenceEnd(speakable)
      const end = sentenceEnd > 0 ? sentenceEnd : findForcedEnd(speakable)

      if (end <= 0) {
        break
      }

      pieces.push(speakable.slice(0, end).trim())
      speakable = speakable.slice(end).trimStart()
    }

    if (isFinal && speakable.trim()) {
      pieces.push(speakable.trim())
      speakable = ''
    }

    return pieces
  }

  /**
   * Moves whole sentences of an unfinished prose line out early. A line
   * that may still become a table, a fence or a list marker waits for its
   * end, and so does text with an open link or emphasis.
   */
  function drainPendingLine(): void {
    if (isInFence || /^\s*(?:[|`~]|[-*+]\s*$|\d+\.?\s*$)/.test(pendingLine)) {
      return
    }

    let end = -1

    for (const match of pendingLine.matchAll(SENTENCE_END)) {
      const candidate = match.index + match[0].length
      const text = pendingLine.slice(0, candidate)
      const hasOpenMarkup = (text.match(/\*\*/g)?.length ?? 0) % 2 === 1
        || (text.match(/`/g)?.length ?? 0) % 2 === 1
        || /\[[^\]]*$|\]\([^)]*$/.test(text)

      if (!hasOpenMarkup && !FALSE_SENTENCE_END.test(text)) {
        end = candidate
      }
    }

    if (end > 0) {
      addLine(pendingLine.slice(0, end))
      pendingLine = pendingLine.slice(end).trimStart()
    }
  }

  /** Adds streamed text and returns the pieces that are ready to speak. */
  function add(delta: string): string[] {
    const lines = (pendingLine + delta).split('\n')

    pendingLine = lines.pop() ?? ''
    lines.forEach(addLine)
    drainPendingLine()

    return takePieces(false)
  }

  /** The rest of the reply, once the chat model has finished. */
  function finish(): string[] {
    if (pendingLine) {
      addLine(pendingLine)
      pendingLine = ''
    }

    return takePieces(true)
  }

  return {
    add,
    finish,
    hasSkippedContent: () => hasSkippedContent,
  }
}
