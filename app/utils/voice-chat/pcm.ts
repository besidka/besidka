/** The rate of the 16-bit mono sound that providers take over a socket. */
export const PCM_SAMPLE_RATE = 24_000

const BASE64_CHUNK_BYTES = 8_192

/** Samples below this level are silence, about -50 dB. */
const SILENCE_LEVEL = 0.003

/**
 * Turns the sound of the microphone into 24 kHz, frame after frame. Each new
 * sample is the average of the time that it covers, which removes most of
 * the sound that the lower rate cannot carry. A slower microphone, such as a
 * Bluetooth headset, gets values between its samples.
 */
export function createPcmResampler(inputRate: number) {
  const step = inputRate / PCM_SAMPLE_RATE
  const width = Math.max(1, step)
  let rest = new Float32Array(0)
  let position = 0

  function readAverage(samples: Float32Array, from: number): number {
    const to = from + width
    let sum = 0

    for (let index = Math.floor(from); index < to; index += 1) {
      const share = Math.min(to, index + 1) - Math.max(from, index)

      sum += (samples[index] ?? 0) * share
    }

    return sum / width
  }

  return function resample(frame: Float32Array): Float32Array {
    const samples = new Float32Array(rest.length + frame.length)

    samples.set(rest)
    samples.set(frame, rest.length)

    const count = Math.max(
      0,
      Math.floor((samples.length - width - position) / step) + 1,
    )
    const output = new Float32Array(count)

    for (let index = 0; index < count; index += 1) {
      output[index] = readAverage(samples, position + index * step)
    }

    const end = position + count * step
    const used = Math.min(samples.length, Math.floor(end))

    rest = samples.slice(used)
    position = end - used

    return output
  }
}

export function encodePcm(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2)
  const view = new DataView(bytes.buffer)

  for (const [index, sample] of samples.entries()) {
    const level = Math.max(-1, Math.min(1, sample))

    view.setInt16(index * 2, Math.round(level * 32_767), true)
  }

  let binary = ''

  for (let start = 0; start < bytes.length; start += BASE64_CHUNK_BYTES) {
    binary += String.fromCharCode(
      ...bytes.subarray(start, start + BASE64_CHUNK_BYTES),
    )
  }

  return btoa(binary)
}

export function decodePcm(base64: string): Float32Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(base64), (character) => {
    return character.charCodeAt(0)
  })
  const view = new DataView(bytes.buffer)
  const samples = new Float32Array(Math.floor(bytes.length / 2))

  for (const index of samples.keys()) {
    samples[index] = view.getInt16(index * 2, true) / 32_768
  }

  return samples
}

export function isSilentPcm(samples: Float32Array): boolean {
  return samples.every(sample => Math.abs(sample) < SILENCE_LEVEL)
}
