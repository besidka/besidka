import { describe, expect, it } from 'vitest'
import { readLogoSize } from '~~/server/utils/organizations/logo-size'

function buildWebp(chunk: string, offset: number, body: number[]) {
  const bytes = new Uint8Array(40)

  bytes.set(new TextEncoder().encode('RIFF'), 0)
  bytes.set(new TextEncoder().encode(`WEBP${chunk}`), 8)
  bytes.set(body, offset)

  return bytes
}

describe('readLogoSize', () => {
  it.each([
    ['extended', buildWebp('VP8X', 24, [0xFF, 0x03, 0, 0xFF, 0x01, 0])],
    ['lossless', buildWebp('VP8L', 21, [0xFF, 0xC3, 0x7F, 0])],
    ['lossy', buildWebp('VP8 ', 26, [0, 0x04, 0, 0x02])],
  ])('reads a WebP image, %s', (_name, bytes) => {
    expect(readLogoSize(bytes, 'image/webp'))
      .toEqual({ width: 1024, height: 512 })
  })

  it('reads a WebP image that is a part of a larger buffer', () => {
    const image = buildWebp('VP8X', 24, [0xFF, 0x03, 0, 0xFF, 0x01, 0])
    const buffer = new Uint8Array(60)

    buffer.set(image, 7)

    expect(readLogoSize(buffer.subarray(7), 'image/webp'))
      .toEqual({ width: 1024, height: 512 })
  })

  it('gives nothing for a file without a readable size', () => {
    expect(readLogoSize(new Uint8Array(40), 'image/webp')).toBeNull()
    expect(readLogoSize(new Uint8Array(8), 'image/webp')).toBeNull()
    expect(readLogoSize(new Uint8Array(40), 'image/png')).toBeNull()
  })
})
