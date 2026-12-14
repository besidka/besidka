import {
  VOICE_INPUT_MAX_PHRASE_SECONDS,
  VOICE_INPUT_MIN_PHRASE_SECONDS,
} from '#shared/utils/voice-input'

export interface VoiceInputFrame {
  samples: Float32Array
  rms: number
}

export interface PhraseCutterStep {
  /** 0 to 1, for the waveform. Zero while the gate is closed. */
  level: number
  voice: boolean
  /** A finished phrase at the input sample rate, ready to encode. */
  phrase: Float32Array | null
  /** Seconds since the gate last heard voice (or since the start). */
  secondsSinceVoice: number
}

const VOICE_MARGIN_DB = 10
const VOICE_MIN_DB = -50
const GATE_ON_SECONDS = 0.06
const GATE_OFF_SECONDS = 0.25
const CUT_SILENCE_SECONDS = 0.6
const CUT_MIN_VOICE_SECONDS = 0.5
const LONG_SILENCE_SECONDS = 1.2
const SHORT_MIN_VOICE_SECONDS = 0.15
const FORCED_CUT_SECONDS = 12
const FORCED_CUT_WINDOW_SECONDS = 2
const PREROLL_SECONDS = 0.3
const TAIL_SECONDS = 0.25
const FLOOR_MIN_DB = -90
const FLOOR_MAX_DB = -30
const LEVEL_RANGE_DB = 40

export function rmsToDecibels(rms: number): number {
  return 20 * Math.log10(Math.max(rms, 1e-8))
}

function concatFrames(frames: readonly VoiceInputFrame[]): Float32Array {
  const length = frames.reduce((total, frame) => {
    return total + frame.samples.length
  }, 0)
  const output = new Float32Array(length)
  let offset = 0

  for (const frame of frames) {
    output.set(frame.samples, offset)
    offset += frame.samples.length
  }

  return output
}

function padToMinimum(samples: Float32Array, sampleRate: number) {
  const minimum = Math.ceil(
    (VOICE_INPUT_MIN_PHRASE_SECONDS + 0.05) * sampleRate,
  )

  if (samples.length >= minimum) {
    return samples
  }

  const padded = new Float32Array(minimum)

  padded.set(samples)

  return padded
}

/**
 * Splits microphone frames into phrases at natural pauses. A gate with an
 * adaptive noise floor and hysteresis decides what is voice; a phrase ends
 * after 600 ms of silence (or 1.2 s for a very short word), is cut at the
 * quietest recent frame once it reaches 12 s, and a stretch with no voice
 * never becomes a phrase, so silence costs nothing.
 */
export class PhraseCutter {
  private readonly frameSeconds: number[] = []
  private noiseFloorDb = -60
  private gateOpen = false
  private aboveCount = 0
  private belowSeconds = 0
  private preroll: VoiceInputFrame[] = []
  private phrase: VoiceInputFrame[] = []
  private phraseVoiceSeconds = 0
  private phraseSeconds = 0
  private silenceSeconds = 0
  private sinceVoiceSeconds = 0

  constructor(private readonly sampleRate: number) {}

  push(frame: VoiceInputFrame): PhraseCutterStep {
    const seconds = frame.samples.length / this.sampleRate
    const decibels = rmsToDecibels(frame.rms)
    const isLoud = decibels > this.noiseFloorDb + VOICE_MARGIN_DB
      && decibels > VOICE_MIN_DB

    this.updateGate(isLoud, seconds)

    if (!this.gateOpen) {
      this.trackNoiseFloor(decibels)
    }

    this.sinceVoiceSeconds = this.gateOpen
      ? 0
      : this.sinceVoiceSeconds + seconds

    const phrase = this.collect(frame, seconds)
    const level = this.gateOpen
      ? Math.min(
        1,
        Math.max(0.08, (decibels - this.noiseFloorDb) / LEVEL_RANGE_DB),
      )
      : 0

    return {
      level,
      voice: this.gateOpen,
      phrase,
      secondsSinceVoice: this.sinceVoiceSeconds,
    }
  }

  /** The phrase in progress at stop, if it holds any voice. */
  flush(): Float32Array | null {
    if (this.phraseVoiceSeconds < SHORT_MIN_VOICE_SECONDS) {
      this.resetPhrase()

      return null
    }

    return this.emit(this.phrase.length)
  }

  get hasPendingVoice(): boolean {
    return this.phraseVoiceSeconds >= SHORT_MIN_VOICE_SECONDS
  }

  private updateGate(isLoud: boolean, seconds: number) {
    if (isLoud) {
      this.aboveCount += seconds
      this.belowSeconds = 0

      if (!this.gateOpen && this.aboveCount >= GATE_ON_SECONDS) {
        this.gateOpen = true
      }

      return
    }

    this.aboveCount = 0
    this.belowSeconds += seconds

    if (this.gateOpen && this.belowSeconds >= GATE_OFF_SECONDS) {
      this.gateOpen = false
    }
  }

  private trackNoiseFloor(decibels: number) {
    const weight = decibels < this.noiseFloorDb ? 0.3 : 0.03
    const next = this.noiseFloorDb + (decibels - this.noiseFloorDb) * weight

    this.noiseFloorDb = Math.min(FLOOR_MAX_DB, Math.max(FLOOR_MIN_DB, next))
  }

  private collect(
    frame: VoiceInputFrame,
    seconds: number,
  ): Float32Array | null {
    if (this.phrase.length === 0 && !this.gateOpen) {
      this.preroll.push(frame)
      this.frameSeconds.push(seconds)

      let prerollSeconds = this.frameSeconds.reduce((total, value) => {
        return total + value
      }, 0)

      while (prerollSeconds > PREROLL_SECONDS && this.preroll.length > 1) {
        this.preroll.shift()
        prerollSeconds -= this.frameSeconds.shift() ?? 0
      }

      return null
    }

    if (this.phrase.length === 0) {
      this.phrase = [...this.preroll]
      this.phraseSeconds = this.frameSeconds.reduce((total, value) => {
        return total + value
      }, 0)
      this.preroll = []
      this.frameSeconds.length = 0
    }

    this.phrase.push(frame)
    this.phraseSeconds += seconds

    if (this.gateOpen) {
      this.phraseVoiceSeconds += seconds
      this.silenceSeconds = 0
    } else {
      this.silenceSeconds += seconds
    }

    if (
      (this.silenceSeconds >= CUT_SILENCE_SECONDS
        && this.phraseVoiceSeconds >= CUT_MIN_VOICE_SECONDS)
      || (this.silenceSeconds >= LONG_SILENCE_SECONDS
        && this.phraseVoiceSeconds >= SHORT_MIN_VOICE_SECONDS)
    ) {
      const tailFrames = Math.ceil(TAIL_SECONDS / seconds)
      const silentFrames = Math.round(this.silenceSeconds / seconds)
      const keep = Math.max(
        1,
        this.phrase.length - Math.max(0, silentFrames - tailFrames),
      )

      return this.emit(keep)
    }

    if (this.silenceSeconds >= LONG_SILENCE_SECONDS) {
      this.resetPhrase()

      return null
    }

    if (
      this.phraseSeconds >= FORCED_CUT_SECONDS
      || this.phraseSeconds >= VOICE_INPUT_MAX_PHRASE_SECONDS - 0.5
    ) {
      return this.emit(this.findQuietCut(seconds))
    }

    return null
  }

  private findQuietCut(seconds: number): number {
    const window = Math.ceil(FORCED_CUT_WINDOW_SECONDS / seconds)
    const start = Math.max(1, this.phrase.length - window)
    let quietest = this.phrase.length
    let quietestRms = Number.POSITIVE_INFINITY

    for (let index = start; index < this.phrase.length; index += 1) {
      const rms = this.phrase[index]?.rms ?? Number.POSITIVE_INFINITY

      if (rms < quietestRms) {
        quietestRms = rms
        quietest = index + 1
      }
    }

    return quietest
  }

  private emit(frameCount: number): Float32Array {
    const head = this.phrase.slice(0, frameCount)
    const rest = this.phrase.slice(frameCount)
    const samples = padToMinimum(concatFrames(head), this.sampleRate)

    this.resetPhrase()

    if (rest.length > 0 && this.gateOpen) {
      this.phrase = rest
      this.phraseSeconds = rest.reduce((total, frame) => {
        return total + frame.samples.length / this.sampleRate
      }, 0)
      this.phraseVoiceSeconds = this.phraseSeconds
    }

    return samples
  }

  private resetPhrase() {
    this.phrase = []
    this.phraseSeconds = 0
    this.phraseVoiceSeconds = 0
    this.silenceSeconds = 0
  }
}
