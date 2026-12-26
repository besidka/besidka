import { listSpokenWords } from '~/utils/voice-chat/spoken-words'

/** Two people rarely use the same pairs of words by chance. */
const ECHO_PAIR_SHARE = 0.6

function listWordPairs(text: string): string[] {
  const words = listSpokenWords(text)

  return words.slice(1).map((word, index) => `${words[index]} ${word}`)
}

/**
 * True when the microphone has heard the voice of the app and not the user.
 * The browser removes most of that sound, but a loud speaker can leave
 * enough for a transcript. A question about the answer uses some of the same
 * words, so only neighboring words count.
 */
export function isEchoOfVoice(text: string, spokenText: string): boolean {
  const pairs = listWordPairs(text)

  if (!pairs.length) {
    return false
  }

  const spokenPairs = new Set(listWordPairs(spokenText))
  const sharedPairs = pairs.filter(pair => spokenPairs.has(pair))

  return sharedPairs.length / pairs.length >= ECHO_PAIR_SHARE
}
