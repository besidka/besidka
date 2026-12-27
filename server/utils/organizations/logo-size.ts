import type { ImageSize } from '@besidka/doc-renderer/image-size'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import { readImageSize } from '@besidka/doc-renderer/image-size'

const WEBP_CHUNK_OFFSET = 12
const WEBP_HEADER_LENGTH = 30

/** Reads the size from the first chunk: extended, lossless or lossy. */
function readWebpSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < WEBP_HEADER_LENGTH) {
    return null
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunk = String.fromCharCode(
    ...bytes.subarray(WEBP_CHUNK_OFFSET, WEBP_CHUNK_OFFSET + 4),
  )

  if (chunk === 'VP8X') {
    return {
      width: (view.getUint32(24, true) & 0xFFFFFF) + 1,
      height: (view.getUint32(26, true) >>> 8) + 1,
    }
  }

  if (chunk === 'VP8L') {
    const bits = view.getUint32(21, true)

    return {
      width: (bits & 0x3FFF) + 1,
      height: ((bits >>> 14) & 0x3FFF) + 1,
    }
  }

  if (chunk === 'VP8 ') {
    return {
      width: view.getUint16(26, true) & 0x3FFF,
      height: view.getUint16(28, true) & 0x3FFF,
    }
  }

  return null
}

export function readLogoSize(
  bytes: Uint8Array,
  mediaType: ProfileAvatarMediaType,
): ImageSize | null {
  return mediaType === 'image/webp'
    ? readWebpSize(bytes)
    : readImageSize(bytes, mediaType)
}
