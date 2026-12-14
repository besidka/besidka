import { describe, expect, it } from 'vitest'
import {
  VOICE_INPUT_MAX_PHRASE_SECONDS,
  VOICE_INPUT_SAMPLE_RATE,
} from '#shared/utils/voice-input'
import { readVoiceInputWav } from '~~/server/utils/voice-input/wav'

interface WavOptions {
  dataBytes?: number
  audioFormat?: number
  channels?: number
  sampleRate?: number
  bitsPerSample?: number
  riff?: string
  wave?: string
  extraChunk?: boolean
  omitData?: boolean
  actualDataBytes?: number
}

function writeTag(view: DataView, offset: number, tag: string) {
  for (let index = 0; index < 4; index++) {
    view.setUint8(offset + index, tag.charCodeAt(index))
  }
}

function buildWav(options: WavOptions = {}): Uint8Array {
  const dataBytes = options.dataBytes ?? VOICE_INPUT_SAMPLE_RATE * 2
  const actualDataBytes = options.actualDataBytes ?? dataBytes
  const extraSize = options.extraChunk ? 8 + 5 + 1 : 0
  const dataChunkSize = options.omitData ? 0 : 8 + actualDataBytes
  const total = 12 + 24 + extraSize + dataChunkSize
  const bytes = new Uint8Array(total)
  const view = new DataView(bytes.buffer)
  writeTag(view, 0, options.riff ?? 'RIFF')
  view.setUint32(4, total - 8, true)
  writeTag(view, 8, options.wave ?? 'WAVE')

  let offset = 12

  writeTag(view, offset, 'fmt ')
  view.setUint32(offset + 4, 16, true)
  view.setUint16(offset + 8, options.audioFormat ?? 1, true)
  view.setUint16(offset + 10, options.channels ?? 1, true)
  view.setUint32(offset + 12, options.sampleRate ?? 16_000, true)
  view.setUint32(offset + 16, 32_000, true)
  view.setUint16(offset + 20, 2, true)
  view.setUint16(offset + 22, options.bitsPerSample ?? 16, true)
  offset += 24

  if (options.extraChunk) {
    writeTag(view, offset, 'LIST')
    view.setUint32(offset + 4, 5, true)
    offset += 8 + 5 + 1
  }

  if (!options.omitData) {
    writeTag(view, offset, 'data')
    view.setUint32(offset + 4, dataBytes, true)
  }

  return bytes
}

function failureOf(action: () => unknown) {
  try {
    action()
  } catch (exception) {
    return exception as { status: number, message: string }
  }

  throw new Error('Expected a throw')
}

describe('readVoiceInputWav', () => {
  it('accepts 16 kHz mono PCM16 and measures the duration', () => {
    const info = readVoiceInputWav(buildWav({ dataBytes: 32_000 * 2 }))

    expect(info).toEqual({ seconds: 2, dataBytes: 64_000 })
  })

  it('rounds the duration to two decimals', () => {
    const info = readVoiceInputWav(buildWav({ dataBytes: 16_000 }))

    expect(info.seconds).toBe(0.5)
    expect(readVoiceInputWav(buildWav({ dataBytes: 20_002 })).seconds)
      .toBe(0.63)
  })

  it('skips unknown chunks with odd size padding before data', () => {
    const info = readVoiceInputWav(buildWav({ extraChunk: true }))

    expect(info.seconds).toBe(1)
  })

  it('accepts a phrase of exactly the maximum length', () => {
    const maxBytes = VOICE_INPUT_MAX_PHRASE_SECONDS * 32_000

    expect(readVoiceInputWav(buildWav({ dataBytes: maxBytes })).seconds)
      .toBe(VOICE_INPUT_MAX_PHRASE_SECONDS)
  })

  it('measures from the bytes present when the header claims more', () => {
    const info = readVoiceInputWav(buildWav({
      dataBytes: 32_000 * 10,
      actualDataBytes: 32_000,
    }))

    expect(info.seconds).toBe(1)
  })

  it('rejects a file shorter than a WAV header with 415', () => {
    const failure = failureOf(() => {
      readVoiceInputWav(new Uint8Array(20))
    })

    expect(failure.status).toBe(415)
  })

  it('rejects a file that is not RIFF/WAVE', () => {
    expect(failureOf(() => {
      readVoiceInputWav(buildWav({ riff: 'RIFX' }))
    }).status).toBe(415)
    expect(failureOf(() => {
      readVoiceInputWav(buildWav({ wave: 'AVI ' }))
    }).status).toBe(415)
  })

  it('rejects a WAV without a data chunk', () => {
    expect(failureOf(() => {
      readVoiceInputWav(buildWav({ omitData: true }))
    }).status).toBe(415)
  })

  it('rejects the wrong sample rate, channels, bit depth or format', () => {
    for (const options of [
      { sampleRate: 44_100 },
      { sampleRate: 48_000 },
      { channels: 2 },
      { bitsPerSample: 8 },
      { bitsPerSample: 32 },
      { audioFormat: 3 },
    ]) {
      const failure = failureOf(() => {
        readVoiceInputWav(buildWav(options))
      })

      expect(failure.status).toBe(415)
      expect(failure.message).toBe('Unsupported recording format')
    }
  })

  it('rejects a phrase shorter than the minimum with 400', () => {
    const failure = failureOf(() => {
      readVoiceInputWav(buildWav({ dataBytes: 2_000 }))
    })

    expect(failure.status).toBe(400)
    expect(failure.message).toBe('Recording is too short')
  })

  it('rejects a phrase longer than the maximum with 400', () => {
    const failure = failureOf(() => {
      readVoiceInputWav(buildWav({
        dataBytes: 32_000 * (VOICE_INPUT_MAX_PHRASE_SECONDS + 1),
      }))
    })

    expect(failure.status).toBe(400)
    expect(failure.message).toBe('Recording is too long')
  })
})
