import { createError } from 'evlog'
import {
  FEEDBACK_IMAGE_MAX_BYTES,
  FEEDBACK_IMAGES_MAX,
  formatFeedbackImageMaxSize,
  isFeedbackImageMediaType,
} from '#shared/utils/feedback'
import type { FeedbackImageMediaType } from '#shared/utils/feedback'
import type { FeedbackStoredImage } from '~~/server/db/schemas/feedback'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { normalizeMediaType } from '#shared/utils/files'
import {
  releaseGlobalTransformSlot,
  reserveGlobalTransformSlot,
} from '~~/server/utils/files/file-governance'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { sniffProfileAvatarMediaType } from '~~/server/utils/profile-avatar/store'
import {
  stripProfileAvatarMetadata,
} from '~~/server/utils/profile-avatar/strip-metadata'

export const FEEDBACK_R2_PREFIX = 'feedback/'

export const FEEDBACK_TRANSFORM_MIN_BYTES = 500 * 1024

export const FEEDBACK_TRANSFORM_WIDTH = 1600

const FEEDBACK_IMAGE_EXTENSIONS: Record<FeedbackImageMediaType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

const FEEDBACK_IMAGE_NAME_PATTERN
  = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp)$/

export interface PreparedFeedbackImage {
  bytes: Uint8Array
  type: FeedbackImageMediaType
}

export interface StoreFeedbackImagesResult {
  images: FeedbackStoredImage[]
  failed: number
  transformed: number
  transformSkipped: string[]
}

export function isFeedbackImageName(value: string): boolean {
  return FEEDBACK_IMAGE_NAME_PATTERN.test(value)
}

export function getFeedbackImageStorageKey(
  feedbackId: number,
  name: string,
): string {
  return `${FEEDBACK_R2_PREFIX}${feedbackId}/${name}`
}

export function getFeedbackImageMediaTypeFromName(
  name: string,
): FeedbackImageMediaType | null {
  if (name.endsWith('.png')) {
    return 'image/png'
  }

  if (name.endsWith('.jpg')) {
    return 'image/jpeg'
  }

  if (name.endsWith('.webp')) {
    return 'image/webp'
  }

  return null
}

function createImageTypeError(fileName: string) {
  return createError({
    message: `"${fileName}" is not a PNG, JPEG or WebP image.`,
    status: 415,
    why: 'Screenshots can be PNG, JPEG or WebP',
    fix: 'Attach a PNG, JPEG or WebP image',
  })
}

/**
 * Checks one picked screenshot the way the profile photo is checked: the
 * declared type, the size, the real type of the bytes, and the metadata
 * stripped without decoding pixels. Returns the bytes to store.
 */
export async function prepareFeedbackImage(
  file: File,
): Promise<PreparedFeedbackImage> {
  const fileName = file.name || 'Screenshot'
  const declaredType = normalizeMediaType(file.type || '')

  if (!declaredType || !isFeedbackImageMediaType(declaredType)) {
    throw createImageTypeError(fileName)
  }

  if (file.size > FEEDBACK_IMAGE_MAX_BYTES) {
    throw createError({
      message: `"${fileName}" is larger than ${formatFeedbackImageMaxSize()}.`,
      status: 413,
      why: `Each screenshot can be up to ${formatFeedbackImageMaxSize()}`,
      fix: 'Crop it or attach a smaller image',
    })
  }

  const bytes = new Uint8Array(await file.arrayBuffer())

  if (sniffProfileAvatarMediaType(bytes) !== declaredType) {
    throw createImageTypeError(fileName)
  }

  const stripped = stripProfileAvatarMetadata(bytes, declaredType)

  if (!stripped) {
    throw createError({
      message: `"${fileName}" could not be read as an image.`,
      status: 415,
      why: 'The file structure could not be read',
      fix: 'Save it again as PNG, JPEG or WebP and attach it again',
    })
  }

  return { bytes: stripped, type: declaredType }
}

export function assertFeedbackImageCount(count: number): void {
  if (count > FEEDBACK_IMAGES_MAX) {
    throw createError({
      message: `You can attach up to ${FEEDBACK_IMAGES_MAX} screenshots.`,
      status: 400,
      why: `More than ${FEEDBACK_IMAGES_MAX} screenshots were sent`,
      fix: 'Remove some screenshots and send again',
    })
  }
}

export function shouldTransformFeedbackImage(
  image: PreparedFeedbackImage,
): boolean {
  return image.type !== 'image/webp'
    || image.bytes.byteLength > FEEDBACK_TRANSFORM_MIN_BYTES
}

async function transformFeedbackImage(
  image: PreparedFeedbackImage,
): Promise<PreparedFeedbackImage | string> {
  const reservation = await reserveGlobalTransformSlot()

  if (!reservation.reserved) {
    return reservation.reason ?? 'global-limit'
  }

  try {
    const transformed = await (
      await useImageTransform()
        .input(image.bytes as unknown as ReadableStream<Uint8Array>)
        .transform({ width: FEEDBACK_TRANSFORM_WIDTH, fit: 'scale-down' })
        .output({ format: 'image/webp', quality: 85 })
    ).response()

    if (!transformed.body) {
      throw new Error('Transform response body was empty')
    }

    const bytes = new Uint8Array(await new Response(
      transformed.body as unknown as ReadableStream<Uint8Array>,
    ).arrayBuffer())

    if (bytes.byteLength === 0 || bytes.byteLength >= image.bytes.byteLength) {
      return 'not-smaller'
    }

    return { bytes, type: 'image/webp' }
  } catch {
    await releaseGlobalTransformSlot()

    return 'error'
  }
}

/**
 * Stores the screenshots of one feedback row in R2, one after another (the
 * Workers connection limit). Each image goes through the host-paid Cloudflare
 * Images transform only when it helps (not WebP, or over 500 KB), from the
 * global monthly pool; a refused slot or a failure keeps the stripped
 * original. A failed upload is counted and never fails the submission.
 */
export async function storeFeedbackImages(input: {
  feedbackId: number
  images: PreparedFeedbackImage[]
  logger: LoggerLike
}): Promise<StoreFeedbackImagesResult> {
  const storage = useFileStorage()
  const result: StoreFeedbackImagesResult = {
    images: [],
    failed: 0,
    transformed: 0,
    transformSkipped: [],
  }

  for (const original of input.images) {
    let image = original

    if (shouldTransformFeedbackImage(original)) {
      const transformed = await transformFeedbackImage(original)

      if (typeof transformed === 'string') {
        result.transformSkipped.push(transformed)
      } else {
        image = transformed
        result.transformed++
      }
    }

    const name = `${crypto.randomUUID()}.${FEEDBACK_IMAGE_EXTENSIONS[image.type]}`

    try {
      await storage.put(
        getFeedbackImageStorageKey(input.feedbackId, name),
        image.bytes,
        { httpMetadata: { contentType: image.type } },
      )
      result.images.push({
        name,
        type: image.type,
        size: image.bytes.byteLength,
      })
    } catch (exception) {
      result.failed++
      input.logger.set({
        feedbackImages: {
          operation: 'r2-put',
          error: exceptionMessage(exception),
        },
      })
    }
  }

  return result
}

/**
 * Deletes the R2 objects of the given feedback rows in one batch call per
 * 1000 keys. Throws when R2 fails, so a purge stays retryable.
 */
export async function deleteFeedbackImageObjects(
  rows: { id: number, images: FeedbackStoredImage[] | null }[],
): Promise<number> {
  const keys = rows.flatMap((row) => {
    return (row.images ?? []).map((image) => {
      return getFeedbackImageStorageKey(row.id, image.name)
    })
  })

  if (keys.length === 0) {
    return 0
  }

  const storage = useFileStorage()

  for (let index = 0; index < keys.length; index += 1000) {
    await storage.delete(keys.slice(index, index + 1000))
  }

  return keys.length
}
