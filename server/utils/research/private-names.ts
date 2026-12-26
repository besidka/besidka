const WORD = /[\p{L}\p{M}\p{N}]+/gu
const NAME_WORD_CHARACTERS = 4
const STEM_DIFFERENCE = 2

/** German writes every noun like a name, so a capital letter proves nothing. */
const GERMAN_WORDS = /\b(?:der|die|das|und|ist|nicht|ein|eine|wir|mit)\b/g
const GERMAN_WORDS_MIN = 3

interface PrivateNamesInput {
  text: string
  /** The names that the model found in the chat. */
  privateNames: string[]
  /** The user may name someone here, and it goes to the search anyway. */
  request: string
  chatContext: string
}

interface PrivateNamesCheck {
  /** The names that the text holds, whole or in part. */
  names: string[]
  /** The text without them. */
  cleaned: string
}

function getWords(text: string): string[] {
  return text.match(WORD) ?? []
}

/** Words, with whatever stands between them, such as a dot or a quote. */
function createPattern(words: string[], flags: string): RegExp {
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${words.join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`,
    flags,
  )
}

/** The start of a name counts too: "Acme Dachy" of "Acme Dachy Sp. z o.o.". */
function findNameStart(words: string[], text: string): string[] {
  for (let count = words.length; count > 1; count -= 1) {
    const start = words.slice(0, count)

    if (createPattern(start, 'u').test(text)) {
      return start
    }
  }

  return []
}

function isSameStem(first: string, second: string): boolean {
  const [short, long] = first.length < second.length
    ? [first, second]
    : [second, first]

  return short.length >= NAME_WORD_CHARACTERS
    && long.length - short.length <= STEM_DIFFERENCE
    && long.startsWith(short)
}

function createChatWords(chatContext: string, names: string[][]) {
  const chat = names.reduce((text, words) => {
    return words.length > 0
      ? text.replace(createPattern(words, 'gu'), ' ')
      : text
  }, chatContext)
  const words = getWords(chat)
  const isGerman = (chat.match(GERMAN_WORDS)?.length ?? 0) >= GERMAN_WORDS_MIN

  return {
    ordinary: new Set(words.filter(word => word === word.toLowerCase())),
    /** What stays when the model writes it twice: it can be the subject. */
    kept: words
      .filter(word => isGerman || word === word.toLowerCase())
      .map(word => word.toLowerCase()),
  }
}

/**
 * Many companies have names of ordinary words. "Heat Pump Service AB" must not
 * take "heat pump" out of the subject, so a single word is private only when
 * the chat does not also use it as an ordinary word.
 */
export function checkPrivateNames(
  input: PrivateNamesInput,
): PrivateNamesCheck {
  const { chatContext, privateNames, request, text } = input
  const requestWords = new Set(getWords(request.toLowerCase()))
  const names = privateNames.map((name) => {
    return { name, words: getWords(name) }
  }).filter(({ words }) => {
    return words.some(word => !isInRequest(word))
  })
  const chatWords = createChatWords(
    chatContext, names.map(({ words }) => words),
  )
  const textWords = new Set(getWords(text.toLowerCase()))
  const found = new Set<string>()
  let cleaned = text

  function isInRequest(word: string): boolean {
    return requestWords.has(word.toLowerCase())
  }

  function isKept(word: string): boolean {
    return chatWords.kept.some((chatWord) => {
      return chatWord === word || isSameStem(chatWord, word)
    })
  }

  for (const { name, words } of names) {
    const nameStart = findNameStart(words, text)
    const start = nameStart.every(isInRequest) ? [] : nameStart
    const privateWords = words.map(word => word.toLowerCase())
      .filter((word) => {
        return word.length >= NAME_WORD_CHARACTERS
          && textWords.has(word)
          && !requestWords.has(word)
          && !chatWords.ordinary.has(word)
      })

    if (!start.length && !privateWords.length) {
      continue
    }

    found.add(name)

    const isWhole = start.length === words.length

    if (
      start.length > 0
      && (isWhole || start.some(word => !isKept(word.toLowerCase())))
    ) {
      cleaned = cleaned.replace(createPattern(start, 'gu'), ' ')
    }

    for (const word of privateWords.filter(word => !isKept(word))) {
      cleaned = cleaned.replace(createPattern([word], 'giu'), ' ')
    }
  }

  return { names: [...found], cleaned: cleaned.replace(/\s+/g, ' ').trim() }
}
