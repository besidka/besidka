/** Loudness that fills the bars, as a share of full scale. */
const FULL_LEVEL_RMS = 0.12

const SPEECH_RMS = 0.012

export interface VoiceLevel {
  level: number
  voice: boolean
}

/** Reads how loud the microphone is right now, for the moving bars. */
export function createLevelMeter(
  context: AudioContext,
  microphone: MediaStream,
) {
  const source = context.createMediaStreamSource(microphone)
  const analyser = context.createAnalyser()

  analyser.fftSize = 1_024
  source.connect(analyser)

  const samples = new Float32Array(analyser.fftSize)

  function read(): VoiceLevel {
    analyser.getFloatTimeDomainData(samples)

    let sum = 0

    for (const sample of samples) {
      sum += sample * sample
    }

    const loudness = Math.sqrt(sum / samples.length)

    return {
      level: Math.min(1, loudness / FULL_LEVEL_RMS),
      voice: loudness >= SPEECH_RMS,
    }
  }

  function stop(): void {
    source.disconnect()
  }

  return { read, stop }
}

export type VoiceLevelMeter = ReturnType<typeof createLevelMeter>
