import { describe, expect, it } from 'vitest'
import { PhraseCutter, rmsToDecibels } from '~/utils/voice-input/vad'
import type { VoiceInputFrame } from '~/utils/voice-input/vad'

const SAMPLE_RATE = 16_000
const FRAME_SAMPLES = 480
const FRAME_SECONDS = FRAME_SAMPLES / SAMPLE_RATE
const SILENCE_RMS = 0.001
const VOICE_RMS = 0.1

function frame(rms: number): VoiceInputFrame {
  return {
    samples: new Float32Array(FRAME_SAMPLES).fill(rms),
    rms,
  }
}

function framesFor(seconds: number): number {
  return Math.round(seconds / FRAME_SECONDS)
}

function feed(cutter: PhraseCutter, rms: number, seconds: number) {
  const phrases: Float32Array[] = []
  const steps = []

  for (let index = 0; index < framesFor(seconds); index += 1) {
    const step = cutter.push(frame(rms))

    steps.push(step)

    if (step.phrase) {
      phrases.push(step.phrase)
    }
  }

  return { phrases, steps }
}

describe('rmsToDecibels', () => {
  it('converts amplitude to dBFS and clamps silence', () => {
    expect(rmsToDecibels(1)).toBe(0)
    expect(rmsToDecibels(0.1)).toBeCloseTo(-20)
    expect(rmsToDecibels(0)).toBeCloseTo(-160)
  })
})

describe('PhraseCutter', () => {
  it('never cuts a phrase from silence alone', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)
    const { phrases, steps } = feed(cutter, SILENCE_RMS, 30)

    expect(phrases).toHaveLength(0)
    expect(steps.every(step => !step.voice && step.level === 0)).toBe(true)
    expect(cutter.flush()).toBeNull()
    expect(steps.at(-1)?.secondsSinceVoice).toBeCloseTo(30, 0)
  })

  it('cuts a phrase after 600 ms of silence that follows speech', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)

    feed(cutter, SILENCE_RMS, 1)

    const speech = feed(cutter, VOICE_RMS, 1.5)

    expect(speech.phrases).toHaveLength(0)
    expect(speech.steps.some(step => step.voice)).toBe(true)
    expect(speech.steps.at(-1)?.level).toBeGreaterThan(0)

    const pause = feed(cutter, SILENCE_RMS, 1)

    expect(pause.phrases).toHaveLength(1)

    const phraseSeconds = (pause.phrases[0]?.length ?? 0) / SAMPLE_RATE

    expect(phraseSeconds).toBeGreaterThan(1.5)
    expect(phraseSeconds).toBeLessThan(2.4)
  })

  it('keeps a short word until the longer pause', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)

    feed(cutter, SILENCE_RMS, 1)
    feed(cutter, VOICE_RMS, 0.3)

    const shortPause = feed(cutter, SILENCE_RMS, 0.8)

    expect(shortPause.phrases).toHaveLength(0)

    const longPause = feed(cutter, SILENCE_RMS, 0.8)

    expect(longPause.phrases).toHaveLength(1)
  })

  it('forces a cut once a phrase reaches 12 seconds', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)

    feed(cutter, SILENCE_RMS, 1)

    const speech = feed(cutter, VOICE_RMS, 13)

    expect(speech.phrases).toHaveLength(1)

    const seconds = (speech.phrases[0]?.length ?? 0) / SAMPLE_RATE

    expect(seconds).toBeGreaterThan(10)
    expect(seconds).toBeLessThanOrEqual(12.4)
    expect(cutter.hasPendingVoice).toBe(true)
  })

  it('flushes the phrase in progress at stop and pads it', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)

    feed(cutter, SILENCE_RMS, 1)
    feed(cutter, VOICE_RMS, 0.2)

    const phrase = cutter.flush()

    expect(phrase).not.toBeNull()
    expect((phrase?.length ?? 0) / SAMPLE_RATE).toBeGreaterThanOrEqual(0.35)
    expect(cutter.hasPendingVoice).toBe(false)
  })

  it('ignores a click shorter than the gate', () => {
    const cutter = new PhraseCutter(SAMPLE_RATE)

    feed(cutter, SILENCE_RMS, 1)
    cutter.push(frame(VOICE_RMS))

    const after = feed(cutter, SILENCE_RMS, 2)

    expect(after.phrases).toHaveLength(0)
    expect(cutter.flush()).toBeNull()
  })
})
