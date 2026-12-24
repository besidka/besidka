export interface VoiceInputLanguageOption {
  value: string
  label: string
}

/**
 * Languages offered as a dictation hint. Auto-detect handles the rest, but
 * on short phrases it mixes up close languages (Ukrainian, Russian,
 * Polish), so a hint helps. Codes are ISO 639-1.
 */
export const VOICE_INPUT_LANGUAGE_CODES = [
  'en',
  'uk',
  'pl',
  'de',
  'fr',
  'es',
  'it',
  'pt',
  'nl',
  'cs',
  'sk',
  'ro',
  'hu',
  'sv',
  'da',
  'fi',
  'no',
  'tr',
  'el',
  'ru',
  'ar',
  'he',
  'hi',
  'ja',
  'ko',
  'zh',
] as const

export function getVoiceInputLanguageLabel(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** "does not list Ukrainian or Icelandic, so it can write them wrong". */
export function getUnlistedLanguagesText(codes: string[]): string {
  const labels = codes.map((code) => {
    return getVoiceInputLanguageLabel(code)
  })

  return `does not list ${labels.join(' or ')}, so it can write `
    + `${labels.length > 1 ? 'them' : 'it'} wrong`
}

export function getVoiceInputLanguageOptions(): VoiceInputLanguageOption[] {
  const options = VOICE_INPUT_LANGUAGE_CODES.map((code) => {
    return { value: code, label: getVoiceInputLanguageLabel(code) }
  }).sort((left, right) => {
    return left.label.localeCompare(right.label)
  })

  return [{ value: '', label: 'Auto-detect' }, ...options]
}
