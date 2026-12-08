/**
 * Reads the pixel size from the header of a PNG or JPEG without decoding it.
 * The renderer uses it to check its limits, and the app server uses it to
 * decide whether an image must be scaled down before a render. No
 * dependencies, so importing it never pulls a renderer into a bundle.
 */
const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]

export function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] as number) * 0x1000000)
    + ((bytes[offset + 1] as number) << 16)
    + ((bytes[offset + 2] as number) << 8)
    + (bytes[offset + 3] as number)
  )
}

export interface ImageSize {
  width: number
  height: number
}

export function readPngSize(bytes: Uint8Array): ImageSize | null {
  const isPng = PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)

  if (!isPng || bytes.length < 24) {
    return null
  }

  return { width: readUint32(bytes, 16), height: readUint32(bytes, 20) }
}

export function readJpegSize(bytes: Uint8Array): ImageSize | null {
  if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) {
    return null
  }

  let offset = 2

  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xFF) {
      return null
    }

    const marker = bytes[offset + 1] as number

    if (marker === 0xFF) {
      offset += 1
      continue
    }

    const length = ((bytes[offset + 2] as number) << 8)
      | (bytes[offset + 3] as number)
    const isFrameHeader = marker >= 0xC0
      && marker <= 0xCF
      && marker !== 0xC4
      && marker !== 0xC8
      && marker !== 0xCC

    if (isFrameHeader) {
      return {
        height: ((bytes[offset + 5] as number) << 8)
          | (bytes[offset + 6] as number),
        width: ((bytes[offset + 7] as number) << 8)
          | (bytes[offset + 8] as number),
      }
    }

    if (length < 2) {
      return null
    }

    offset += 2 + length
  }

  return null
}

export function readImageSize(
  bytes: Uint8Array,
  mediaType: 'image/png' | 'image/jpeg',
): ImageSize | null {
  return mediaType === 'image/png' ? readPngSize(bytes) : readJpegSize(bytes)
}
