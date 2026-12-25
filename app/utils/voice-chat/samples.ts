/** One recorded sample per voice and language (`docs/chats/voice-chat.md`). */
const SAMPLES_PATH = '/voice-chat/samples'

const SAMPLE_LANGUAGES = ['en', 'uk'] as const

/** The sample in the user's language when there is one, else in English. */
export function getVoiceSampleUrl(
  modelId: string,
  voiceId: string,
  language: string,
): string {
  const base = language.toLowerCase().split('-')[0]
  const sampleLanguage = SAMPLE_LANGUAGES.find((candidate) => {
    return candidate === base
  }) ?? 'en'

  return `${SAMPLES_PATH}/${modelId}/${voiceId}-${sampleLanguage}.mp3`
}
