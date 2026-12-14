import { describe, expect, it } from 'vitest'
import { encodeWav, resampleTo16k } from '~/utils/voice-input/wav'

function readText(view: DataView, offset: number, length: number): string {
  let text = ''

  for (let index = 0; index < length; index += 1) {
    text += String.fromCharCode(view.getUint8(offset + index))
  }

  return text
}

describe('resampleTo16k', () => {
  it('returns 16 kHz input unchanged', () => {
    const samples = new Float32Array([0.1, 0.2])

    expect(resampleTo16k(samples, 16_000)).toBe(samples)
  })

  it('downsamples 48 kHz to a third of the length', () => {
    const samples = new Float32Array(48_000).fill(0.5)
    const output = resampleTo16k(samples, 48_000)

    expect(output).toHaveLength(16_000)
    expect(output[100]).toBeCloseTo(0.5)
  })

  it('handles the fractional 44.1 kHz ratio', () => {
    const samples = new Float32Array(44_100).fill(-0.25)
    const output = resampleTo16k(samples, 44_100)

    expect(output).toHaveLength(16_000)
    expect(output[8_000]).toBeCloseTo(-0.25)
  })
})

describe('encodeWav', () => {
  it('writes a 16 kHz mono PCM16 header', () => {
    const wav = encodeWav(new Float32Array(1_600))
    const view = new DataView(wav.buffer)

    expect(wav.byteLength).toBe(44 + 3_200)
    expect(readText(view, 0, 4)).toBe('RIFF')
    expect(readText(view, 8, 4)).toBe('WAVE')
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(readText(view, 36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(3_200)
  })

  it('clamps samples to the 16-bit range', () => {
    const wav = encodeWav(new Float32Array([2, -2, 0]))
    const view = new DataView(wav.buffer)

    expect(view.getInt16(44, true)).toBe(32_767)
    expect(view.getInt16(46, true)).toBe(-32_768)
    expect(view.getInt16(48, true)).toBe(0)
  })
})
