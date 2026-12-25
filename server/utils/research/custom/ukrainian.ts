const UKRAINIAN_LETTERS = /[іїєґ]/iu
const RUSSIAN_LETTERS = /[ыэъё]/iu

/** Common words that Ukrainian has and Russian does not. */
const UKRAINIAN_WORDS = new Set([
  'чи', 'це', 'цей', 'ця', 'ці', 'що', 'щоб', 'як', 'який', 'яка', 'яке',
  'хто', 'коли', 'чому', 'скільки', 'або', 'але', 'ще', 'дуже', 'треба',
  'можна',
])

const NAMES_RUSSIAN = /рос[іи]йськ|русск|russian/iu

/** The model copies up to 20 words, so 20 can be a part of a longer text. */
const MAX_COMPLETE_WORDS = 19

export function hasOnlyUkrainianLetters(text: string): boolean {
  return UKRAINIAN_LETTERS.test(text) && !RUSSIAN_LETTERS.test(text)
}

function countMatches(text: string, letters: RegExp): number {
  return text.match(new RegExp(letters, 'giu'))?.length ?? 0
}

/**
 * For a few sentences or more. Ukrainian of that length always has letters of
 * its own, and a quote of the other language does not outweigh them.
 */
export function isRussianText(text: string): boolean {
  return /\p{Script=Cyrillic}/u.test(text)
    && countMatches(text, RUSSIAN_LETTERS)
    >= countMatches(text, UKRAINIAN_LETTERS)
}

/**
 * Whether the user's own words are Ukrainian for sure. A small model takes
 * "Чи це правда?" for Russian, because it has none of the letters that only
 * Ukrainian has. Words that name Russian can ask for a report in it, so they
 * prove nothing, and neither does a copy that may have lost its end.
 */
export function isUkrainianRequest(ownWords: string): boolean {
  const words = ownWords.toLowerCase().match(/[\p{L}'’]+/gu) ?? []

  if (
    words.length > MAX_COMPLETE_WORDS
    || RUSSIAN_LETTERS.test(ownWords)
    || NAMES_RUSSIAN.test(ownWords)
  ) {
    return false
  }

  return UKRAINIAN_LETTERS.test(ownWords)
    || words.some(word => UKRAINIAN_WORDS.has(word))
}
