import { Unzlib } from 'fflate'
import { collectImageIds } from '../spec/bounds.ts'
import type { DocumentSpec } from '../spec/v1.ts'
import { RenderError } from './errors.ts'
import { readJpegSize, readPngSize, readUint32 } from '../image-size.ts'

export type ImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp'

export interface ImageAsset {
  bytes: Uint8Array
  mediaType: ImageMediaType
}

export type RenderAssets = Map<string, ImageAsset>

export interface PreparedImage {
  bytes: Uint8Array
  kind: 'png' | 'jpeg'
  mediaType: 'image/png' | 'image/jpeg'
  width: number
  height: number
}

export const IMAGE_LIMITS = {
  bytesEach: 5 * 1024 * 1024,
  bytesTotal: 20 * 1024 * 1024,
  dimensionMax: 16384,
  pixelsMax: 10_000_000,
} as const

class InflateOverflow extends Error {}

const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

function pngDecodesWithinBound(
  bytes: Uint8Array,
  width: number,
  height: number,
): boolean {
  const channels = PNG_CHANNELS[bytes[25] as number]
  const bitDepth = bytes[24] as number

  if (!channels || !bitDepth) {
    return false
  }

  const rowBytes = Math.ceil(width * channels * bitDepth / 8)
  const bound = height * (1 + rowBytes) + height * 8 + 1024
  let produced = 0
  const inflater = new Unzlib((chunk) => {
    produced += chunk.length

    if (produced > bound) {
      throw new InflateOverflow()
    }
  })
  let offset = 8

  try {
    while (offset + 12 <= bytes.length) {
      const length = readUint32(bytes, offset)
      const type = String.fromCharCode(
        ...bytes.subarray(offset + 4, offset + 8),
      )

      if (type === 'IDAT') {
        inflater.push(bytes.subarray(offset + 8, offset + 8 + length), false)
      }

      if (type === 'IEND') {
        break
      }

      offset += 12 + length
    }

    inflater.push(new Uint8Array(0), true)
  } catch {
    return false
  }

  return true
}

export function prepareImage(fileId: string, asset: ImageAsset): PreparedImage {
  if (asset.mediaType === 'image/webp') {
    throw new RenderError(
      'unsupported_image',
      `Image ${fileId}: WebP must be converted to PNG or JPEG before rendering`,
    )
  }

  if (asset.bytes.length === 0 || asset.bytes.length > IMAGE_LIMITS.bytesEach) {
    throw new RenderError('image_too_large', `Image ${fileId} exceeds 5 MB`)
  }

  const isPng = asset.mediaType === 'image/png'
  const size = isPng ? readPngSize(asset.bytes) : readJpegSize(asset.bytes)

  if (!size || size.width < 1 || size.height < 1) {
    throw new RenderError(
      'unsupported_image',
      `Image ${fileId}: bytes do not match ${asset.mediaType}`,
    )
  }

  const isTooLarge = size.width > IMAGE_LIMITS.dimensionMax
    || size.height > IMAGE_LIMITS.dimensionMax
    || size.width * size.height > IMAGE_LIMITS.pixelsMax

  if (isTooLarge) {
    throw new RenderError('image_too_large', `Image ${fileId} has too many pixels`)
  }

  if (isPng && !pngDecodesWithinBound(asset.bytes, size.width, size.height)) {
    throw new RenderError(
      'image_too_large',
      `Image ${fileId} inflates beyond its declared size`,
    )
  }

  return {
    bytes: asset.bytes,
    kind: isPng ? 'png' : 'jpeg',
    mediaType: isPng ? 'image/png' : 'image/jpeg',
    width: size.width,
    height: size.height,
  }
}

/**
 * Resolves every image the spec references. The renderer never fetches:
 * ownership is decided by the caller, who passes the bytes in.
 */
export function prepareImages(
  spec: DocumentSpec,
  assets: RenderAssets,
): Map<string, PreparedImage> {
  let total = 0

  for (const asset of assets.values()) {
    total += asset.bytes.length
  }

  if (total > IMAGE_LIMITS.bytesTotal) {
    throw new RenderError('assets_too_large', 'Assets exceed 20 MB in total')
  }

  const prepared = new Map<string, PreparedImage>()

  for (const fileId of collectImageIds(spec)) {
    if (prepared.has(fileId)) {
      continue
    }

    const asset = assets.get(fileId)

    if (!asset) {
      throw new RenderError('missing_asset', `Image ${fileId} was not provided`)
    }

    prepared.set(fileId, prepareImage(fileId, asset))
  }

  return prepared
}

export interface ImageRowLayout {
  height: number
  widths: number[]
}

/**
 * One height for every image of a row, so photos with different proportions
 * line up at the top and at the bottom. The images and the gaps fill `width`
 * unless `maxHeight` limits the row first. In a row so narrow that the gaps
 * take most of it, the images keep half of `width`, so no size is negative.
 */
export function layoutImageRow(
  images: readonly { width: number, height: number }[],
  width: number,
  maxHeight: number,
  gap: number,
): ImageRowLayout {
  const ratios = images.map(image => image.width / image.height)
  const totalRatio = ratios.reduce((total, ratio) => total + ratio, 0)
  const gaps = gap * (images.length - 1)
  const available = Math.max(width - gaps, width / 2)
  const height = Math.min(available / totalRatio, maxHeight)

  return { height, widths: ratios.map(ratio => ratio * height) }
}

export function requireImage(
  images: ReadonlyMap<string, PreparedImage>,
  fileId: string,
): PreparedImage {
  const image = images.get(fileId)

  if (!image) {
    throw new RenderError('missing_asset', `Image ${fileId} was not provided`)
  }

  return image
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''

  for (let start = 0; start < bytes.length; start += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(start, start + chunkSize))
  }

  return btoa(binary)
}
