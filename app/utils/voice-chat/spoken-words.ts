/** Scripts that write a sentence without spaces between the words. */
const UNSPACED_SCRIPT = new RegExp(
  '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
  + '\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]',
  'u',
)

/**
 * What a user says to end the reading, in the languages of
 * `spoken-notices.ts` and in those of the providers without a live voice.
 */
const STOP_PHRASES = [
  'stop', 'stop it', 'stop talking', 'stop reading', 'please stop',
  'stop please', 'okay stop', 'ok stop', 'be quiet', 'quiet', 'silence',
  'enough', 'that\'s enough', 'shut up',
  'стоп', 'стій', 'зупинись', 'зупини', 'досить', 'годі', 'тихо', 'замовкни',
  'перестань',
  'stopp', 'halt', 'hör auf', 'aufhören', 'genug', 'ruhe', 'sei still',
  'arrête', 'arrêtez', 'arrête-toi', 'arrêtez-vous', 'ça suffit', 'assez',
  'tais-toi', 'taisez-vous',
  'para', 'para ya', 'basta', 'basta ya', 'detente', 'silencio', 'cállate',
  'fermati', 'ferma', 'smettila', 'silenzio', 'zitto',
  'pare', 'chega', 'silêncio',
  'stój', 'przestań', 'dość', 'wystarczy', 'cisza', 'zatrzymaj się',
  '停', '停止', '停下', '停一下', '别说了', '够了',
  'ストップ', '止めて', 'やめて', '止まって',
]

function splitUnspaced(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') {
    return [...text]
  }

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })

  return [...segmenter.segment(text)]
    .filter(part => part.isWordLike)
    .map(part => part.segment)
}

/** The words of a text in small letters, without the punctuation. */
export function listSpokenWords(text: string): string[] {
  const runs = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? []

  return runs.flatMap((run) => {
    return UNSPACED_SCRIPT.test(run) ? splitUnspaced(run) : [run]
  })
}

/** An "uh-huh" or a "don't" is one word here, as a person would count it. */
export function countSpokenWords(text: string): number {
  return text.split(/\s+/).reduce((count, token) => {
    const words = listSpokenWords(token)

    return count + (UNSPACED_SCRIPT.test(token)
      ? words.length
      : Math.min(words.length, 1))
  }, 0)
}

function normalize(text: string): string {
  return listSpokenWords(text.replace(/[’ʼ]/g, '\'')).join(' ')
}

const STOP_TEXTS = new Set(STOP_PHRASES.map(normalize))

/** True for "Stop." and also for "Stop, stop!", but not for a longer wish. */
export function isStopRequest(text: string): boolean {
  const said = normalize(text)
  const words = said.split(' ')
  const isOneWord = new Set(words).size === 1

  return STOP_TEXTS.has(said) || (isOneWord && STOP_TEXTS.has(words[0]!))
}
