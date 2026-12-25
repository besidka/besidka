/**
 * A soft double tone, played the moment the voice model hands a question to
 * the chat model (BES-702). The voice itself follows about 0.7 s later, so
 * the sound must be over before that; it is also why it is made here and not
 * loaded from a file.
 */
const TONES = [
  { frequency: 523.25, startSeconds: 0 },
  { frequency: 783.99, startSeconds: 0.09 },
]

const TONE_SECONDS = 0.13

const PEAK_GAIN = 0.05

/** The sound must end before the voice starts. */
export const HEARD_SOUND_MS = Math.round(
  (Math.max(...TONES.map(tone => tone.startSeconds)) + TONE_SECONDS) * 1_000,
)

/** Call it from a tap: iPhone starts audio only then. */
export function createHeardSound() {
  const context = new AudioContext()

  context.resume().catch(() => {})

  function play(): void {
    if (context.state !== 'running') {
      return
    }

    for (const tone of TONES) {
      const start = context.currentTime + tone.startSeconds
      const oscillator = context.createOscillator()
      const gain = context.createGain()

      oscillator.type = 'sine'
      oscillator.frequency.value = tone.frequency
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(PEAK_GAIN, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + TONE_SECONDS)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + TONE_SECONDS)
    }
  }

  async function close(): Promise<void> {
    if (context.state !== 'closed') {
      await context.close()
    }
  }

  return { play, close }
}
