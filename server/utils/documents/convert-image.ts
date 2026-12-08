import type { ImageSize } from '@besidka/doc-renderer/image-size'
import { readImageSize } from '@besidka/doc-renderer/image-size'
import {
  releaseGlobalTransformSlot,
  reserveGlobalTransformSlot,
} from '~~/server/utils/files/file-governance'

export type DocumentRenderImageMediaType = 'image/png' | 'image/jpeg'

export const DOCUMENT_IMAGE_RENDER_MAX_BYTES = 5 * 1024 * 1024
export const DOCUMENT_IMAGE_RENDER_MAX_PIXELS = 10_000_000
export const DOCUMENT_IMAGE_RENDER_MAX_DIMENSION = 16384
export const DOCUMENT_IMAGE_CONVERT_MAX_EDGE = 3000
export const DOCUMENT_IMAGE_CONVERT_JPEG_QUALITY = 85

export interface ConvertedDocumentImage {
  bytes: Uint8Array
  mediaType: DocumentRenderImageMediaType
}

export type ConvertDocumentImageResult
  = | { ok: true, image: ConvertedDocumentImage, transforms: number }
    | {
      ok: false
      reason: 'pool-exhausted' | 'failed' | 'too-large' | 'cap-reached'
      transforms: number
    }

/**
 * True when PNG or JPEG bytes can go to the renderer as they are: within the
 * per-image byte cap and the pixel limits the renderer enforces. Anything
 * else (WebP, an oversized photo, unreadable header) must be converted.
 */
export function fitsDocumentRenderLimits(
  bytes: Uint8Array,
  mediaType: string,
): boolean {
  if (mediaType !== 'image/png' && mediaType !== 'image/jpeg') {
    return false
  }

  if (bytes.length === 0 || bytes.length > DOCUMENT_IMAGE_RENDER_MAX_BYTES) {
    return false
  }

  const size: ImageSize | null = readImageSize(bytes, mediaType)

  if (!size || size.width < 1 || size.height < 1) {
    return false
  }

  return size.width <= DOCUMENT_IMAGE_RENDER_MAX_DIMENSION
    && size.height <= DOCUMENT_IMAGE_RENDER_MAX_DIMENSION
    && size.width * size.height <= DOCUMENT_IMAGE_RENDER_MAX_PIXELS
}

function toStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new Blob([bytes as Uint8Array<ArrayBuffer>]).stream()
}

async function runTransform(
  bytes: Uint8Array,
  format: DocumentRenderImageMediaType,
): Promise<Uint8Array> {
  const output = await useImageTransform()
    .input(toStream(bytes))
    .transform({
      width: DOCUMENT_IMAGE_CONVERT_MAX_EDGE,
      height: DOCUMENT_IMAGE_CONVERT_MAX_EDGE,
      fit: 'scale-down',
    })
    .output(format === 'image/jpeg'
      ? {
        format,
        quality: DOCUMENT_IMAGE_CONVERT_JPEG_QUALITY,
        background: '#FFFFFF',
        anim: false,
      }
      : { format, anim: false })
  const body = output.response().body

  if (!body) {
    throw new Error('Image transform returned no body')
  }

  return new Uint8Array(await new Response(body).arrayBuffer())
}

async function transformWithSlot(
  bytes: Uint8Array,
  format: DocumentRenderImageMediaType,
): Promise<
  | { ok: true, bytes: Uint8Array }
  | { ok: false, reason: 'pool-exhausted' | 'failed', transforms: 0 }
> {
  const reservation = await reserveGlobalTransformSlot()

  if (!reservation.reserved) {
    return { ok: false, reason: 'pool-exhausted', transforms: 0 }
  }

  try {
    return { ok: true, bytes: await runTransform(bytes, format) }
  } catch {
    await releaseGlobalTransformSlot()

    return { ok: false, reason: 'failed', transforms: 0 }
  }
}

/**
 * Turns an image the renderer cannot take (WebP, or a PNG or JPEG over its
 * byte or pixel limits) into one it can, with the Images binding: scaled
 * down to fit 3000 x 3000, as PNG to keep transparency, or as JPEG when the
 * source is a JPEG or the PNG is still over 5 MB. Each binding call takes one
 * slot of the global monthly transform pool, which guards the Cloudflare
 * Images spend; a call that throws gives its slot back. The user's own
 * lifetime transform slots are never used. Nothing is stored.
 * `maxTransforms` is what the caller's per-user cap still allows: with only
 * one left, a PNG that is still too large after the first pass fails as
 * `cap-reached` instead of taking a second slot. Every result says how many
 * transforms ran, failures included, so the caller can count them.
 */
export async function convertImageForDocument(
  bytes: Uint8Array,
  sourceMediaType: string,
  maxTransforms = 2,
): Promise<ConvertDocumentImageResult> {
  if (maxTransforms < 1) {
    return { ok: false, reason: 'cap-reached', transforms: 0 }
  }

  const firstFormat: DocumentRenderImageMediaType
    = sourceMediaType === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const first = await transformWithSlot(bytes, firstFormat)

  if (!first.ok) {
    return first
  }

  if (fitsDocumentRenderLimits(first.bytes, firstFormat)) {
    return {
      ok: true,
      image: { bytes: first.bytes, mediaType: firstFormat },
      transforms: 1,
    }
  }

  if (firstFormat === 'image/jpeg') {
    return { ok: false, reason: 'too-large', transforms: 1 }
  }

  if (maxTransforms < 2) {
    return { ok: false, reason: 'cap-reached', transforms: 1 }
  }

  const second = await transformWithSlot(bytes, 'image/jpeg')

  if (!second.ok) {
    return { ...second, transforms: 1 }
  }

  if (!fitsDocumentRenderLimits(second.bytes, 'image/jpeg')) {
    return { ok: false, reason: 'too-large', transforms: 2 }
  }

  return {
    ok: true,
    image: { bytes: second.bytes, mediaType: 'image/jpeg' },
    transforms: 2,
  }
}
