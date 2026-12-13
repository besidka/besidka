import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'

const JPEG_KEPT_APP_MARKERS = new Set<number>([0xE0, 0xE2, 0xEE])
const JPEG_STANDALONE_MARKERS = new Set<number>([
  0x01,
  0xD0,
  0xD1,
  0xD2,
  0xD3,
  0xD4,
  0xD5,
  0xD6,
  0xD7,
])
const PNG_DROPPED_CHUNKS = new Set<string>([
  'eXIf',
  'tEXt',
  'iTXt',
  'zTXt',
  'tIME',
])
const WEBP_DROPPED_CHUNKS = new Set<string>(['EXIF', 'XMP '])
const WEBP_VP8X_EXIF_FLAG = 0x08
const WEBP_VP8X_XMP_FLAG = 0x04
const EXIF_ORIENTATION_TAG = 0x0112

function readAscii(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length))
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const output = new Uint8Array(total)
  let offset = 0

  for (const part of parts) {
    output.set(part, offset)
    offset += part.byteLength
  }

  return output
}

/**
 * The EXIF orientation (2 to 8) of a JPEG APP1 segment body, or null when it
 * is missing, normal (1) or unreadable.
 */
export function readExifOrientation(segment: Uint8Array): number | null {
  if (segment.byteLength < 14 || readAscii(segment, 0, 6) !== 'Exif\0\0') {
    return null
  }

  const tiff = segment.subarray(6)
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const byteOrder = readAscii(tiff, 0, 2)

  if (byteOrder !== 'II' && byteOrder !== 'MM') {
    return null
  }

  const littleEndian = byteOrder === 'II'
  const ifdOffset = view.getUint32(4, littleEndian)

  if (ifdOffset + 2 > tiff.byteLength) {
    return null
  }

  const entryCount = view.getUint16(ifdOffset, littleEndian)

  for (let index = 0; index < entryCount; index++) {
    const entryOffset = ifdOffset + 2 + index * 12

    if (entryOffset + 12 > tiff.byteLength) {
      return null
    }

    if (view.getUint16(entryOffset, littleEndian) !== EXIF_ORIENTATION_TAG) {
      continue
    }

    const orientation = view.getUint16(entryOffset + 8, littleEndian)

    return orientation >= 2 && orientation <= 8 ? orientation : null
  }

  return null
}

/**
 * A minimal APP1 segment that carries only the orientation, so a camera
 * photo that relies on it is not shown sideways once the rest of its EXIF
 * (location, camera, dates) is dropped.
 */
export function buildOrientationSegment(orientation: number): Uint8Array {
  const body = new Uint8Array([
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01,
    0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ])
  const length = body.byteLength + 2

  return concatBytes([
    new Uint8Array([0xFF, 0xE1, length >> 8, length & 0xFF]),
    body,
  ])
}

/**
 * Where the entropy-coded data after a scan header ends: the next marker
 * that is not byte stuffing (FF 00), a restart marker (FF D0 to FF D7) or
 * fill (FF FF). Whatever follows the image's EOI, such as the extra
 * pictures of a multi-picture file with their own EXIF, is never copied.
 */
function findScanEnd(bytes: Uint8Array, start: number): number {
  for (let index = start; index < bytes.byteLength - 1; index++) {
    if (bytes[index] !== 0xFF) {
      continue
    }

    const next = bytes[index + 1]!
    const isStuffing = next === 0x00 || next === 0xFF
    const isRestart = next >= 0xD0 && next <= 0xD7

    if (!isStuffing && !isRestart) {
      return index
    }
  }

  return bytes.byteLength
}

function stripJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) {
    return null
  }

  const parts: Uint8Array[] = [bytes.subarray(0, 2)]
  let orientation: number | null = null
  let offset = 2

  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xFF) {
      return null
    }

    let markerOffset = offset + 1

    while (markerOffset < bytes.byteLength && bytes[markerOffset] === 0xFF) {
      markerOffset++
    }

    const marker = bytes[markerOffset]

    if (marker === undefined) {
      return null
    }

    if (marker === 0xD9) {
      parts.push(new Uint8Array([0xFF, 0xD9]))

      break
    }

    if (JPEG_STANDALONE_MARKERS.has(marker)) {
      parts.push(bytes.subarray(markerOffset - 1, markerOffset + 1))
      offset = markerOffset + 1

      continue
    }

    if (markerOffset + 3 > bytes.byteLength) {
      return null
    }

    const length = (bytes[markerOffset + 1]! << 8) | bytes[markerOffset + 2]!
    const segmentEnd = markerOffset + 1 + length

    if (length < 2 || segmentEnd > bytes.byteLength) {
      return null
    }

    if (marker === 0xDA) {
      const scanEnd = findScanEnd(bytes, segmentEnd)

      parts.push(bytes.subarray(markerOffset - 1, scanEnd))
      offset = scanEnd

      continue
    }

    const isAppMarker = marker >= 0xE0 && marker <= 0xEF
    const isMultiPicture = marker === 0xE2
      && readAscii(bytes, markerOffset + 3, 4) === 'MPF\0'
    const isDropped = marker === 0xFE
      || isMultiPicture
      || (isAppMarker && !JPEG_KEPT_APP_MARKERS.has(marker))

    if (marker === 0xE1 && orientation === null) {
      orientation = readExifOrientation(
        bytes.subarray(markerOffset + 3, segmentEnd),
      )
    }

    if (!isDropped) {
      parts.push(bytes.subarray(markerOffset - 1, segmentEnd))
    }

    offset = segmentEnd
  }

  if (orientation !== null) {
    const insertAt = parts.length > 1 && parts[1]![1] === 0xE0 ? 2 : 1

    parts.splice(insertAt, 0, buildOrientationSegment(orientation))
  }

  return concatBytes(parts)
}

function stripPng(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts: Uint8Array[] = [bytes.subarray(0, 8)]
  let offset = 8

  while (offset < bytes.byteLength) {
    if (offset + 12 > bytes.byteLength) {
      return null
    }

    const length = view.getUint32(offset)
    const type = readAscii(bytes, offset + 4, 4)
    const chunkEnd = offset + 12 + length

    if (chunkEnd > bytes.byteLength) {
      return null
    }

    if (!PNG_DROPPED_CHUNKS.has(type)) {
      parts.push(bytes.subarray(offset, chunkEnd))
    }

    offset = chunkEnd

    if (type === 'IEND') {
      break
    }
  }

  return concatBytes(parts)
}

function stripWebp(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength < 12) {
    return null
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const riffEnd = Math.min(view.getUint32(4, true) + 8, bytes.byteLength)
  const parts: Uint8Array[] = []
  let offset = 12

  while (offset < riffEnd) {
    if (offset + 8 > riffEnd) {
      return null
    }

    const type = readAscii(bytes, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const chunkEnd = offset + 8 + size + (size % 2)

    if (offset + 8 + size > riffEnd) {
      return null
    }

    if (!WEBP_DROPPED_CHUNKS.has(type)) {
      const chunk = bytes.slice(offset, Math.min(chunkEnd, riffEnd))

      if (type === 'VP8X' && chunk.byteLength > 8) {
        chunk[8] = chunk[8]! & ~(WEBP_VP8X_EXIF_FLAG | WEBP_VP8X_XMP_FLAG)
      }

      parts.push(chunk)
    }

    offset = chunkEnd
  }

  const body = concatBytes(parts)
  const header = bytes.slice(0, 12)

  new DataView(header.buffer).setUint32(4, body.byteLength + 4, true)

  return concatBytes([header, body])
}

/**
 * The photo without the metadata that can say where and how it was taken:
 * EXIF (location, camera, dates; a JPEG keeps only its orientation), XMP,
 * IPTC, comments and text chunks. Pixels and color profiles stay as they
 * are. Returns null when the file's structure cannot be read.
 */
export function stripProfileAvatarMetadata(
  bytes: Uint8Array,
  mediaType: ProfileAvatarMediaType,
): Uint8Array | null {
  if (mediaType === 'image/jpeg') {
    return stripJpeg(bytes)
  }

  if (mediaType === 'image/png') {
    return stripPng(bytes)
  }

  return stripWebp(bytes)
}
