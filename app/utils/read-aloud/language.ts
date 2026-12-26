/**
 * The language of a reply, for the voice of the device: it needs a language
 * code and reads another language as nonsense. A provider's voice finds the
 * language on its own.
 */

const SCRIPT_LANGUAGES: [RegExp, string][] = [
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/gu, 'ja'],
  [/\p{Script=Hangul}/gu, 'ko'],
  [/\p{Script=Han}/gu, 'zh'],
  [/\p{Script=Arabic}/gu, 'ar'],
  [/\p{Script=Hebrew}/gu, 'he'],
  [/\p{Script=Greek}/gu, 'el'],
  [/\p{Script=Thai}/gu, 'th'],
  [/\p{Script=Devanagari}/gu, 'hi'],
]

const CYRILLIC = /\p{Script=Cyrillic}/gu

const CYRILLIC_LANGUAGES = ['uk', 'ru', 'bg', 'sr', 'mk', 'be', 'kk']

/** Very common short words that the other languages here do not share. */
const COMMON_WORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'of', 'to', 'that', 'you', 'with', 'for', 'this'],
  de: ['der', 'und', 'ist', 'nicht', 'das', 'ein', 'mit', 'auch', 'sie', 'für'],
  fr: ['les', 'des', 'est', 'une', 'dans', 'pour', 'vous', 'avec', 'pas', 'et'],
  es: ['los', 'las', 'una', 'que', 'para', 'con', 'es', 'por', 'el', 'y'],
  it: ['che', 'della', 'sono', 'gli', 'una', 'per', 'è', 'con', 'di', 'il'],
  pt: ['não', 'uma', 'você', 'para', 'com', 'os', 'em', 'são', 'mais', 'é'],
  pl: ['jest', 'nie', 'się', 'na', 'że', 'oraz', 'dla', 'jak', 'czy', 'są'],
  nl: ['het', 'een', 'van', 'niet', 'dat', 'zijn', 'voor', 'met', 'ook', 'de'],
}

const MAX_SAMPLE_CHARACTERS = 2_000

/** One letter in ten is enough: replies mix in names and code. */
const MIN_SCRIPT_SHARE = 0.1

function countMatches(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0
}

function toBaseLanguage(language: string): string {
  return language.toLowerCase().split('-')[0]!
}

function detectCyrillic(text: string, preferred: string[]): string {
  if (/[іїєґ]/i.test(text)) {
    return 'uk'
  }

  if (/[ыэъё]/i.test(text)) {
    return 'ru'
  }

  return preferred.find((language) => {
    return CYRILLIC_LANGUAGES.includes(language)
  }) ?? 'uk'
}

function detectLatin(text: string, preferred: string[]): string {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? []
  const scores = Object.entries(COMMON_WORDS).map(([language, common]) => {
    return {
      language,
      count: words.filter(word => common.includes(word)).length,
    }
  }).toSorted((first, second) => second.count - first.count)
  const [best, next] = scores

  if (best && best.count > 0 && best.count > (next?.count ?? 0)) {
    return best.language
  }

  return preferred.find((language) => {
    return !CYRILLIC_LANGUAGES.includes(language)
      && !SCRIPT_LANGUAGES.some(([, code]) => code === language)
  }) ?? 'en'
}

/**
 * Finds the language from the letters and the most common words.
 * `preferredLanguages` settles what the text alone cannot.
 */
export function detectSpeechLanguage(
  text: string,
  preferredLanguages: readonly string[],
): string {
  const sample = text.slice(0, MAX_SAMPLE_CHARACTERS)
  const letters = countMatches(sample, /\p{L}/gu) || 1
  const preferred = preferredLanguages.map(toBaseLanguage)

  if (countMatches(sample, CYRILLIC) / letters > MIN_SCRIPT_SHARE) {
    return detectCyrillic(sample, preferred)
  }

  const script = SCRIPT_LANGUAGES.find(([pattern]) => {
    return countMatches(sample, pattern) / letters > MIN_SCRIPT_SHARE
  })

  return script?.[1] ?? detectLatin(sample, preferred)
}
