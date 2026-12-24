const HIDDEN_CHARACTER_CLASS
  = '[\\p{Cf}\\p{Default_Ignorable_Code_Point}\\u{E0000}-\\u{E007F}\\u2800]'
const TAG_BLOCK_START = 0xE0000
const TAG_BLOCK_END = 0xE007F
const TAG_SPACE = 0xE0020
const TAG_TILDE = 0xE007E
const BLACK_FLAG = '\u{1F3F4}'
const TAG_RUN_DISPLAY_MAX_CHARACTERS = 60

/**
 * Every character that can hide or reorder text: all of Unicode category
 * Cf (bidi controls, zero-width characters, the BOM, the soft hyphen, the
 * tag block), everything Unicode calls default ignorable (the invisible
 * fillers, the variation selectors, the unassigned code points after the tag
 * block), and the blank braille pattern.
 */
const HIDDEN_CHARACTER_PATTERN = new RegExp(HIDDEN_CHARACTER_CLASS, 'u')

/** The same characters, with a run of tag characters as one match. */
const HIDDEN_RUN_PATTERN = new RegExp(
  `[\\u{E0000}-\\u{E007F}]+|${HIDDEN_CHARACTER_CLASS}`,
  'gu',
)

/**
 * A run of tag-block characters (U+E0000 to U+E007F). Each of U+E0020 to
 * U+E007E is an invisible copy of the ASCII character 0x20 to 0x7E, which is
 * how text is smuggled past a reader.
 */
export const TAG_CHARACTER_RUN_PATTERN = /[\u{E0000}-\u{E007F}]+/gu

const CANCEL_TAG = '\u{E007F}'

/**
 * The subdivision flags Unicode recommends for interchange: England, Scotland
 * and Wales. Nothing else is drawn as a flag, so any other sequence would be a
 * plain black flag that carries text the reader does not see.
 */
const FLAG_TAG_CODES = ['gbeng', 'gbsct', 'gbwls']

const UNSAFE_TEXT_CHARACTERS
  = /(?![\t\n\r])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u{E0000}-\u{E007F}]/gu

/**
 * Removes control, bidi, format and tag characters from text that came from
 * outside, keeping tabs and line breaks, so a skill description cannot hide
 * or reorder what the user reads in a catalog, a list or an approval.
 */
export function stripUnsafeSkillCharacters(text: string): string {
  return text.replace(UNSAFE_TEXT_CHARACTERS, '')
}

export function hasHiddenCharacter(text: string): boolean {
  return HIDDEN_CHARACTER_PATTERN.test(text)
}

export function isTagBlockCharacter(character: string): boolean {
  const codePoint = character.codePointAt(0) ?? 0

  return codePoint >= TAG_BLOCK_START && codePoint <= TAG_BLOCK_END
}

/**
 * The ASCII text hidden in a run of tag characters. The cancel tag
 * (U+E007F) and the tag characters outside U+E0020 to U+E007E carry no text.
 */
export function decodeTagCharacters(text: string): string {
  let decoded = ''

  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0

    if (codePoint >= TAG_SPACE && codePoint <= TAG_TILDE) {
      decoded += String.fromCharCode(codePoint - TAG_BLOCK_START)
    }
  }

  return decoded
}

function encodeTagCharacters(text: string): string {
  return [...text].map((character) => {
    return String.fromCodePoint(TAG_BLOCK_START + character.charCodeAt(0))
  }).join('')
}

const FLAG_TAG_RUNS = new Set(
  FLAG_TAG_CODES.map((code) => {
    return `${encodeTagCharacters(code)}${CANCEL_TAG}`
  }),
)

/**
 * Whether a run of tag characters is the tail of one of the three emoji tag
 * sequences that exist, such as the England flag: a black flag directly before
 * it, then the code of the flag, then the cancel tag. `precedingText` is the
 * text before the run.
 */
export function isEmojiTagSequence(
  precedingText: string,
  run: string,
): boolean {
  return precedingText.endsWith(BLACK_FLAG)
    && FLAG_TAG_RUNS.has(run)
}

export function formatHiddenCharacter(character: string): string {
  const codePoint = character.codePointAt(0) ?? 0

  return `⟨U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}⟩`
}

const EMOJI_BEFORE_VARIATION = /\p{Extended_Pictographic}$/u
const KEYCAP_BASE = /[0-9#*]$/
const KEYCAP_MARK = '\u20E3'
const EMOJI_BEFORE_JOINER
  = /(?:\p{Extended_Pictographic}\uFE0F?|\p{Emoji_Modifier})$/u
const EMOJI_AFTER_JOINER = /^\p{Extended_Pictographic}/u

/**
 * Whether the hidden character at `index` is a part of a normal emoji: the
 * variation selector that gives a heart or a keycap its color, or the joiner
 * between two emoji, such as in a family or the pirate flag. A second one in
 * a row, or one next to other text, is not.
 */
function isEmojiCharacter(text: string, index: number): boolean {
  const character = text[index]
  const before = text.slice(Math.max(0, index - 3), index)

  if (character === '\uFE0F') {
    return EMOJI_BEFORE_VARIATION.test(before)
      || (KEYCAP_BASE.test(before) && text[index + 1] === KEYCAP_MARK)
  }

  return character === '\u200D'
    && EMOJI_BEFORE_JOINER.test(before)
    && EMOJI_AFTER_JOINER.test(text.slice(index + 1, index + 3))
}

/**
 * The hidden characters of a text and where they are, without the parts of a
 * normal emoji.
 */
export function findHiddenCharacters(
  text: string,
): Array<{ character: string, index: number }> {
  const hidden: Array<{ character: string, index: number }> = []

  for (const match of text.matchAll(HIDDEN_RUN_PATTERN)) {
    const [run] = match
    const { index } = match
    const isFlag = isEmojiTagSequence(
      text.slice(Math.max(0, index - 2), index),
      run,
    )

    if (isFlag || isEmojiCharacter(text, index)) {
      continue
    }

    let position = index

    for (const character of run) {
      hidden.push({ character, index: position })
      position += character.length
    }
  }

  return hidden
}

export function replaceHiddenCharacters(
  text: string,
  replace: (character: string) => string,
): string {
  let result = ''
  let end = 0

  for (const { character, index } of findHiddenCharacters(text)) {
    result += text.slice(end, index) + replace(character)
    end = index + character.length
  }

  return result + text.slice(end)
}

function formatTagRun(run: string, isWhole: boolean): string {
  const decoded = decodeTagCharacters(run)

  if (decoded === '') {
    return [...run].map(formatHiddenCharacter).join('')
  }

  const shown = !isWhole && decoded.length > TAG_RUN_DISPLAY_MAX_CHARACTERS
    ? `${decoded.slice(0, TAG_RUN_DISPLAY_MAX_CHARACTERS)}...`
    : decoded

  return `⟨hidden text: «${shown}»⟩`
}

/**
 * Whether `showHiddenCharacters` cuts a hidden text, so what it returns does
 * not show everything the text holds.
 */
export function hasCutHiddenText(text: string): boolean {
  return [...text.matchAll(TAG_CHARACTER_RUN_PATTERN)].some(([run]) => {
    return decodeTagCharacters(run).length > TAG_RUN_DISPLAY_MAX_CHARACTERS
  })
}

/**
 * Makes every hidden character visible as `⟨U+202E⟩`. A run of tag
 * characters that carries text shows that text as `⟨hidden text: «…»⟩`
 * instead of a row of code points, cut at 60 characters unless `isWhole`. The
 * parts of a normal emoji stay as they are.
 */
export function showHiddenCharacters(
  text: string,
  options: { isWhole?: boolean } = {},
): string {
  const withTags = text.replace(
    TAG_CHARACTER_RUN_PATTERN,
    (run, offset: number) => {
      return isEmojiTagSequence(text.slice(0, offset), run)
        ? run
        : formatTagRun(run, options.isWhole === true)
    },
  )

  return replaceHiddenCharacters(withTags, formatHiddenCharacter)
}
