import { createError } from 'evlog'
import {
  VOICE_INPUT_MAX_PHRASE_SECONDS,
  VOICE_INPUT_MIN_PHRASE_SECONDS,
  VOICE_INPUT_SAMPLE_RATE,
} from '#shared/utils/voice-input'

export interface VoiceInputWavInfo {
  seconds: number
  dataBytes: number
}

const PCM_FORMAT = 1
const BYTES_PER_SAMPLE = 2

function readTag(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  )
}

function createWavError(message: string, why: string, status = 415) {
  return createError({
    message,
    status,
    why,
    fix: 'Record again. Voice input sends 16 kHz mono PCM WAV phrases.',
  })
}

interface WavFormat {
  audioFormat: number
  channels: number
  sampleRate: number
  bitsPerSample: number
}

/**
 * Checks that a phrase is the exact WAV shape the composer builds (PCM16,
 * mono, 16 kHz) and measures its length from the data chunk. That length is
 * the server-side billing basis: the cost never depends on a number the
 * browser reports.
 */
export function readVoiceInputWav(bytes: Uint8Array): VoiceInputWavInfo {
  if (bytes.byteLength < 44) {
    throw createWavError('Invalid recording', 'The file is too short to be WAV')
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  if (readTag(view, 0) !== 'RIFF' || readTag(view, 8) !== 'WAVE') {
    throw createWavError('Invalid recording', 'The file is not WAV')
  }

  let offset = 12
  let format: WavFormat | null = null
  let dataBytes: number | null = null

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readTag(view, offset)
    const chunkSize = view.getUint32(offset + 4, true)
    const chunkStart = offset + 8

    if (chunkId === 'fmt ' && chunkSize >= 16) {
      format = {
        audioFormat: view.getUint16(chunkStart, true),
        channels: view.getUint16(chunkStart + 2, true),
        sampleRate: view.getUint32(chunkStart + 4, true),
        bitsPerSample: view.getUint16(chunkStart + 14, true),
      }
    }

    if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, bytes.byteLength - chunkStart)
      break
    }

    offset = chunkStart + chunkSize + (chunkSize % 2)
  }

  if (!format || dataBytes === null) {
    throw createWavError('Invalid recording', 'The WAV file has no audio data')
  }

  if (
    format.audioFormat !== PCM_FORMAT
    || format.channels !== 1
    || format.sampleRate !== VOICE_INPUT_SAMPLE_RATE
    || format.bitsPerSample !== BYTES_PER_SAMPLE * 8
  ) {
    throw createWavError(
      'Unsupported recording format',
      'Only 16 kHz mono 16-bit PCM WAV is accepted',
    )
  }

  const seconds = dataBytes / (VOICE_INPUT_SAMPLE_RATE * BYTES_PER_SAMPLE)

  if (seconds < VOICE_INPUT_MIN_PHRASE_SECONDS) {
    throw createWavError(
      'Recording is too short',
      `A phrase must be at least ${VOICE_INPUT_MIN_PHRASE_SECONDS} s long`,
      400,
    )
  }

  if (seconds > VOICE_INPUT_MAX_PHRASE_SECONDS + 0.5) {
    throw createWavError(
      'Recording is too long',
      `A phrase can be at most ${VOICE_INPUT_MAX_PHRASE_SECONDS} s long`,
      400,
    )
  }

  return {
    seconds: Math.round(seconds * 100) / 100,
    dataBytes,
  }
}
