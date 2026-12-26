const UKRAINIAN_LETTERS = /[іїєґ]/iu
const RUSSIAN_LETTERS = /[ыэъё]/iu

/** Common words that Ukrainian has and Russian does not. */
const UKRAINIAN_WORDS = new Set([
  'чи', 'це', 'цей', 'ця', 'ці', 'що', 'щоб', 'як', 'який', 'яка', 'яке',
  'хто', 'коли', 'чому', 'скільки', 'або', 'але', 'ще', 'дуже', 'треба',
  'можна',
])

const NAMES_RUSSIAN = /рос[іи]йськ|рос\. мов|руськ|русс?к|russian|\bin ru\b/iu

/** "Болгарською", "німецькою", "мовою оригіналу": an ask for a language. */
const NAMES_LANGUAGE = /[сцз]ькою(?!\p{L})|мов(?:ою|і)(?!\p{L})/iu
const NAMES_UKRAINIAN = /українськ(?:ою|ій)(?:\s+мов(?:ою|і))?(?!\p{L})/giu

/** Narrow, because a request can also hold a long quote about Russia. */
const ASKS_FOR_RUSSIAN = new RegExp([
  'рос[іи]йською', 'рос\\. мов', 'по-рос', 'по-рус', 'на русс?ком',
  'русским языком', '\\bin russian\\b', '\\bin ru\\b',
].join('|'), 'iu')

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
 * Bulgarian and Belarusian have some of the same letters as Russian, so this
 * is only for a text that has to be in Ukrainian.
 */
export function isRussianText(text: string): boolean {
  return countMatches(text, RUSSIAN_LETTERS)
    > countMatches(text, UKRAINIAN_LETTERS)
}

/** For one question, which can be too short for a letter of its own. */
export function isCyrillicButNotUkrainian(text: string): boolean {
  return countMatches(text, /\p{Script=Cyrillic}/u)
    > countMatches(text, /\p{Script=Latin}/u)
    && countMatches(text, RUSSIAN_LETTERS)
    >= countMatches(text, UKRAINIAN_LETTERS)
}

/** The model's copy of the user's words can miss an ask after a long quote. */
export function asksForRussian(request: string): boolean {
  return ASKS_FOR_RUSSIAN.test(request)
}

function namesOtherLanguage(text: string): boolean {
  return NAMES_RUSSIAN.test(text)
    || NAMES_LANGUAGE.test(text.replace(NAMES_UKRAINIAN, ''))
}

/**
 * Whether the user's own words are Ukrainian for sure. A small model takes
 * "Чи це правда?" for Russian, because it has none of the letters that only
 * Ukrainian has. Words that name a language can ask for a report in it, so they
 * prove nothing, and neither does a copy that may have lost its end.
 */
export function isUkrainianRequest(ownWords: string): boolean {
  const words = ownWords.toLowerCase().match(/[\p{L}'’]+/gu) ?? []

  if (
    words.length > MAX_COMPLETE_WORDS
    || RUSSIAN_LETTERS.test(ownWords)
    || namesOtherLanguage(ownWords)
  ) {
    return false
  }

  return UKRAINIAN_LETTERS.test(ownWords)
    || words.some(word => UKRAINIAN_WORDS.has(word))
}
