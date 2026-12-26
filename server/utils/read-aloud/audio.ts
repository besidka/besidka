import { APICallError } from '@ai-sdk/provider'
import { isRecord } from '~~/server/utils/voice-input/gateway-transcribe'

export const SPEECH_SAMPLE_RATE = 24_000

const WAV_HEADER_BYTES = 44

const BYTES_PER_SAMPLE = 2

/** All MP3 routes answer with this constant rate. */
const MP3_BITS_PER_SECOND = 128_000

/** One piece is under a minute of speech, so more is a provider fault. */
const MAX_AUDIO_BYTES = 12_000_000

export interface SpeechAudio {
  bytes: Uint8Array
  mediaType: 'audio/wav' | 'audio/mpeg'
}

export function createSpeechError(
  status: number,
  url: string,
  isRetryable = false,
): APICallError {
  return new APICallError({
    message: `Text to speech request failed (${status})`,
    url,
    requestBodyValues: {},
    statusCode: status,
    isRetryable,
  })
}

/** Wraps raw 24 kHz mono PCM16 so that every browser can play it. */
export function wrapPcmAsWav(chunks: Uint8Array[]): Uint8Array {
  const dataBytes = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const wav = new Uint8Array(WAV_HEADER_BYTES + dataBytes)
  const view = new DataView(wav.buffer)

  function writeTag(offset: number, tag: string): void {
    for (let index = 0; index < tag.length; index += 1) {
      view.setUint8(offset + index, tag.charCodeAt(index))
    }
  }

  writeTag(0, 'RIFF')
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true)
  writeTag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SPEECH_SAMPLE_RATE, true)
  view.setUint32(28, SPEECH_SAMPLE_RATE * BYTES_PER_SAMPLE, true)
  view.setUint16(32, BYTES_PER_SAMPLE, true)
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true)
  writeTag(36, 'data')
  view.setUint32(40, dataBytes, true)

  let offset = WAV_HEADER_BYTES

  for (const chunk of chunks) {
    wav.set(chunk, offset)
    offset += chunk.length
  }

  return wav
}

function readTag(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4))
}

/**
 * A streamed WAV declares a length of zero or the largest number, because
 * the server did not know it. Safari then plays nothing or shows no end, so
 * the real lengths are written in.
 */
function repairWavLengths(bytes: Uint8Array): Uint8Array {
  const wav = bytes.slice()
  const view = new DataView(wav.buffer)
  let offset = 12

  while (offset + 8 <= wav.length) {
    const declared = view.getUint32(offset + 4, true)

    if (readTag(wav, offset) === 'data') {
      const available = wav.length - offset - 8

      if (declared === 0 || declared > available) {
        view.setUint32(offset + 4, available, true)
        view.setUint32(4, wav.length - 8, true)
      }

      return wav
    }

    offset += 8 + declared + declared % 2
  }

  return wav
}

/** Reads the format from the bytes: a gateway can answer another one. */
export function toSpeechAudio(bytes: Uint8Array, url: string): SpeechAudio {
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw createSpeechError(502, url)
  }

  if (readTag(bytes, 0) === 'RIFF') {
    return { bytes: repairWavLengths(bytes), mediaType: 'audio/wav' }
  }

  const isMp3 = readTag(bytes, 0).startsWith('ID3')
    || (bytes[0] === 0xFF && (bytes[1]! & 0xE0) === 0xE0)

  if (!isMp3) {
    throw createSpeechError(502, url)
  }

  return { bytes, mediaType: 'audio/mpeg' }
}

/** Seconds of speech, for the cost and the statistics. */
export function measureSpeechSeconds(audio: SpeechAudio): number {
  if (audio.mediaType === 'audio/mpeg') {
    return audio.bytes.length * 8 / MP3_BITS_PER_SECOND
  }

  const view = new DataView(audio.bytes.buffer, audio.bytes.byteOffset)
  const bytesPerSecond = view.getUint32(28, true)

  return bytesPerSecond > 0
    ? (audio.bytes.length - WAV_HEADER_BYTES) / bytesPerSecond
    : 0
}

export function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0))
}

/**
 * Sends JSON and reads the sound of the answer. A refusal keeps only the
 * status and the body of the provider, never the text that was sent.
 */
export async function postForAudio(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

  if (!response.ok) {
    const responseBody = (await response.text()).slice(0, 2_000)
    let data: unknown

    try {
      data = JSON.parse(responseBody)
    } catch {
      data = undefined
    }

    throw new APICallError({
      message: `Text to speech request failed (${response.status})`,
      url,
      requestBodyValues: {},
      statusCode: response.status,
      responseBody,
      data: isRecord(data) ? data : undefined,
      isRetryable: response.status === 429 || response.status >= 500,
    })
  }

  return new Uint8Array(await response.arrayBuffer())
}

/**
 * Downloads a sound that the provider stored for a short time. Only an HTTPS
 * address on an expected host is read, whatever the answer says.
 */
export async function downloadSpeech(
  address: string,
  allowedHostSuffix: string,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const url = new URL(address.replace(/^http:/, 'https:'))

  if (
    url.protocol !== 'https:'
    || !`.${url.hostname}`.endsWith(allowedHostSuffix)
  ) {
    throw createSpeechError(502, url.origin)
  }

  const response = await fetch(url, { signal, redirect: 'manual' })

  if (!response.ok) {
    throw createSpeechError(502, url.origin, true)
  }

  return new Uint8Array(await response.arrayBuffer())
}
