import { VOICE_INPUT_SAMPLE_RATE } from '#shared/utils/voice-input'

/**
 * Resamples mono audio to 16 kHz. A box filter as wide as the step removes
 * most energy above the new Nyquist frequency before samples are dropped,
 * which is enough for speech recognition and costs one pass. Fractional
 * ratios (44.1 kHz) use linear interpolation over the filtered signal.
 */
export function resampleTo16k(
  samples: Float32Array,
  inputRate: number,
): Float32Array {
  if (inputRate === VOICE_INPUT_SAMPLE_RATE) {
    return samples
  }

  const ratio = inputRate / VOICE_INPUT_SAMPLE_RATE
  const outputLength = Math.floor(samples.length / ratio)
  const output = new Float32Array(outputLength)
  const width = Math.max(1, Math.round(ratio))
  const half = Math.floor(width / 2)
  const prefix = new Float64Array(samples.length + 1)

  for (let index = 0; index < samples.length; index += 1) {
    prefix[index + 1] = (prefix[index] ?? 0) + (samples[index] ?? 0)
  }

  function filtered(index: number): number {
    const start = Math.max(0, index - half)
    const end = Math.min(samples.length, start + width)

    return ((prefix[end] ?? 0) - (prefix[start] ?? 0)) / (end - start)
  }

  for (let index = 0; index < outputLength; index += 1) {
    const position = index * ratio
    const left = Math.floor(position)
    const fraction = position - left
    const right = Math.min(samples.length - 1, left + 1)

    output[index] = filtered(left) * (1 - fraction)
      + filtered(right) * fraction
  }

  return output
}

/**
 * A 16 kHz, mono, 16-bit PCM WAV file: the only shape the transcription
 * route accepts, so the server can measure the length itself.
 */
export function encodeWav(samples: Float32Array): Uint8Array {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  function writeText(offset: number, text: string) {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index))
    }
  }

  writeText(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, VOICE_INPUT_SAMPLE_RATE, true)
  view.setUint32(28, VOICE_INPUT_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, dataBytes, true)

  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0))

    view.setInt16(
      44 + index * 2,
      sample < 0 ? sample * 0x8000 : sample * 0x7fff,
      true,
    )
  }

  return new Uint8Array(buffer)
}

export function encodePhraseWav(
  samples: Float32Array,
  inputRate: number,
): Uint8Array {
  return encodeWav(resampleTo16k(samples, inputRate))
}
