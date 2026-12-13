import { describe, expect, it } from 'vitest'
import {
  readExifOrientation,
  stripProfileAvatarMetadata,
} from '../../../../../server/utils/profile-avatar/strip-metadata'

const encoder = new TextEncoder()

function bytes(...parts: (number[] | Uint8Array | string)[]): Uint8Array {
  const arrays = parts.map((part) => {
    if (typeof part === 'string') {
      return encoder.encode(part)
    }

    return part instanceof Uint8Array ? part : new Uint8Array(part)
  })
  const total = arrays.reduce((sum, part) => sum + part.byteLength, 0)
  const output = new Uint8Array(total)
  let offset = 0

  for (const part of arrays) {
    output.set(part, offset)
    offset += part.byteLength
  }

  return output
}

function jpegSegment(marker: number, body: Uint8Array): Uint8Array {
  const length = body.byteLength + 2

  return bytes([0xFF, marker, length >> 8, length & 0xFF], body)
}

function exifBody(orientation: number): Uint8Array {
  return bytes(
    'Exif\0\0',
    [0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00],
    [0x02, 0x00],
    [0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0, 0, 0],
    [0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0x26, 0, 0, 0],
    [0, 0, 0, 0],
    'GPS-SECRET-LOCATION',
  )
}

function includesText(data: Uint8Array, text: string): boolean {
  return new TextDecoder('latin1').decode(data).includes(text)
}

function pngChunk(type: string, data: Uint8Array | string): Uint8Array {
  const body = typeof data === 'string' ? encoder.encode(data) : data
  const length = body.byteLength

  return bytes(
    [length >>> 24, (length >> 16) & 0xFF, (length >> 8) & 0xFF, length & 0xFF],
    type,
    body,
    [0, 0, 0, 0],
  )
}

function webpChunk(type: string, data: Uint8Array | string): Uint8Array {
  const body = typeof data === 'string' ? encoder.encode(data) : data
  const size = body.byteLength
  const padding = size % 2 ? [0] : []

  return bytes(
    type,
    [size & 0xFF, (size >> 8) & 0xFF, (size >> 16) & 0xFF, size >>> 24],
    body,
    padding,
  )
}

describe('stripProfileAvatarMetadata', () => {
  it('drops EXIF, XMP and comments from a JPEG but keeps orientation', () => {
    const jfif = jpegSegment(0xE0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]))
    const icc = jpegSegment(0xE2, bytes('ICC_PROFILE\0', [1, 1]))
    const scan = bytes([0xFF, 0xDA, 0x00, 0x02], [0x12, 0x34, 0xFF, 0x00])
    const input = bytes(
      [0xFF, 0xD8],
      jfif,
      jpegSegment(0xE1, exifBody(6)),
      jpegSegment(0xE1, bytes('http://ns.adobe.com/xap/1.0/\0<xmp>XMP-SECRET')),
      jpegSegment(0xED, bytes('Photoshop 3.0\0IPTC-SECRET')),
      icc,
      jpegSegment(0xFE, bytes('COMMENT-SECRET')),
      jpegSegment(0xDB, bytes([0, 1, 2, 3])),
      scan,
      [0xFF, 0xD9],
    )

    const output = stripProfileAvatarMetadata(input, 'image/jpeg')!

    expect(output).not.toBeNull()

    for (const secret of [
      'GPS-SECRET',
      'XMP-SECRET',
      'IPTC-SECRET',
      'COMMENT-SECRET',
    ]) {
      expect(includesText(output, secret)).toBe(false)
    }

    expect(includesText(output, 'JFIF')).toBe(true)
    expect(includesText(output, 'ICC_PROFILE')).toBe(true)
    expect(Array.from(output.subarray(0, 2))).toEqual([0xFF, 0xD8])
    expect(Array.from(output.subarray(-6))).toEqual([
      0x12, 0x34, 0xFF, 0x00, 0xFF, 0xD9,
    ])

    const app1Offset = 2 + jfif.byteLength

    expect(Array.from(output.subarray(app1Offset, app1Offset + 2)))
      .toEqual([0xFF, 0xE1])
    expect(readExifOrientation(output.subarray(app1Offset + 4))).toBe(6)
  })

  it('adds no orientation segment to a JPEG without one', () => {
    const input = bytes(
      [0xFF, 0xD8],
      jpegSegment(0xE1, exifBody(1)),
      [0xFF, 0xDA, 0x00, 0x02, 0xAB, 0xFF, 0xD9],
    )

    const output = stripProfileAvatarMetadata(input, 'image/jpeg')!

    expect(Array.from(output)).toEqual([
      0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xAB, 0xFF, 0xD9,
    ])
  })

  it('drops pictures appended after EOI and the MPF index', () => {
    const secondImage = bytes(
      [0xFF, 0xD8],
      jpegSegment(0xE1, exifBody(1)),
      [0xFF, 0xDA, 0x00, 0x02, 0x01, 0xFF, 0xD9],
    )
    const input = bytes(
      [0xFF, 0xD8],
      jpegSegment(0xE2, bytes('MPF\0MPF-SECRET')),
      [0xFF, 0xDA, 0x00, 0x02, 0xAB, 0xFF, 0x00, 0xFF, 0xD3, 0xCD],
      [0xFF, 0xD9],
      secondImage,
    )

    const output = stripProfileAvatarMetadata(input, 'image/jpeg')!

    expect(includesText(output, 'GPS-SECRET')).toBe(false)
    expect(includesText(output, 'MPF-SECRET')).toBe(false)
    expect(Array.from(output)).toEqual([
      0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x02, 0xAB, 0xFF, 0x00, 0xFF, 0xD3, 0xCD,
      0xFF, 0xD9,
    ])
  })

  it('keeps every scan of a progressive JPEG', () => {
    const table = jpegSegment(0xC4, bytes([1, 2]))
    const input = bytes(
      [0xFF, 0xD8],
      [0xFF, 0xDA, 0x00, 0x02, 0x11],
      table,
      jpegSegment(0xFE, bytes('COMMENT-SECRET')),
      [0xFF, 0xDA, 0x00, 0x02, 0x22, 0xFF, 0xD9],
    )

    const output = stripProfileAvatarMetadata(input, 'image/jpeg')!

    expect(Array.from(output)).toEqual(Array.from(bytes(
      [0xFF, 0xD8],
      [0xFF, 0xDA, 0x00, 0x02, 0x11],
      table,
      [0xFF, 0xDA, 0x00, 0x02, 0x22, 0xFF, 0xD9],
    )))
  })

  it('refuses a JPEG with a broken segment length', () => {
    const input = bytes([0xFF, 0xD8, 0xFF, 0xE1, 0x40, 0x00, 0x01])

    expect(stripProfileAvatarMetadata(input, 'image/jpeg')).toBeNull()
  })

  it('drops text, time and EXIF chunks from a PNG', () => {
    const signature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    const header = pngChunk('IHDR', new Uint8Array(13))
    const iccp = pngChunk('iCCP', 'profile\0\0data')
    const data = pngChunk('IDAT', new Uint8Array([1, 2, 3]))
    const end = pngChunk('IEND', new Uint8Array())
    const input = bytes(
      signature,
      header,
      iccp,
      pngChunk('tEXt', 'Author\0TEXT-SECRET'),
      pngChunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0ITXT-SECRET'),
      pngChunk('zTXt', 'Comment\0\0ZTXT-SECRET'),
      pngChunk('eXIf', exifBody(1)),
      pngChunk('tIME', new Uint8Array(7)),
      data,
      end,
    )

    const output = stripProfileAvatarMetadata(input, 'image/png')!

    expect(Array.from(output)).toEqual(
      Array.from(bytes(signature, header, iccp, data, end)),
    )
  })

  it('drops EXIF and XMP chunks from a WebP and clears their flags', () => {
    const vp8x = webpChunk(
      'VP8X',
      new Uint8Array([0x2C, 0, 0, 0, 9, 0, 0, 9, 0, 0]),
    )
    const image = webpChunk('VP8 ', new Uint8Array([1, 2, 3]))
    const body = bytes(
      'WEBP',
      vp8x,
      image,
      webpChunk('EXIF', exifBody(1)),
      webpChunk('XMP ', 'XMP-SECRET'),
    )
    const size = body.byteLength
    const input = bytes(
      'RIFF',
      [size & 0xFF, (size >> 8) & 0xFF, (size >> 16) & 0xFF, size >>> 24],
      body,
    )

    const output = stripProfileAvatarMetadata(input, 'image/webp')!

    expect(includesText(output, 'GPS-SECRET')).toBe(false)
    expect(includesText(output, 'XMP-SECRET')).toBe(false)
    expect(output[20]).toBe(0x20)

    const view = new DataView(output.buffer, output.byteOffset)

    expect(view.getUint32(4, true)).toBe(output.byteLength - 8)
    expect(output.byteLength).toBe(12 + vp8x.byteLength + image.byteLength)
  })
})
