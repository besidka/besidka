import { createError } from 'evlog'
import type { FilePolicy } from '#shared/types/files.d'
import type {
  ConvertedImageUploadFormat,
  ImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import {
  DEFAULT_IMAGE_UPLOAD_PREFERENCES,
  IMAGE_UPLOAD_FORMAT_HEADER,
  IMAGE_UPLOAD_FORMAT_MEDIA_TYPES,
  IMAGE_UPLOAD_MAX_WIDTHS,
  IMAGE_UPLOAD_MAX_WIDTH_HEADER,
  IMAGE_UPLOAD_QUALITY_HEADER,
  IMAGE_UPLOAD_QUALITY_MAX,
  IMAGE_UPLOAD_QUALITY_MIN,
  hasImageTransformsInPlan,
  parseImageUploadFormat,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
  replaceImageExtension,
  resolveImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import { getRequestHeader } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import {
  releaseImageTransformSlots,
  reserveImageTransformSlots,
} from '~~/server/utils/files/file-governance'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

function readHeaderValue<Value>(
  event: RequestEvent,
  header: string,
  parse: (value: unknown) => Value | null,
  expected: string,
): Value | null {
  const raw = getRequestHeader(event, header)

  if (!raw) {
    return null
  }

  const parsed = parse(raw.trim().toLowerCase())

  if (parsed === null) {
    throw createError({
      message: 'Invalid image upload setting',
      status: 400,
      why: `${header} must be ${expected}`,
    })
  }

  return parsed
}

/**
 * The format, width and quality an uploaded image is saved with. Without
 * transforms in the user's plan it is always `original` and the headers are
 * ignored. Otherwise each `X-Image-*` header (the composer's choice for this
 * upload) wins over the saved default, which wins over the built-in default.
 * A header that is present but invalid is a 400, so a typo never silently
 * falls back.
 */
export async function resolveUploadImagePreferences(
  event: RequestEvent,
  userId: number,
  policy: FilePolicy,
): Promise<ImageUploadPreferences> {
  if (!hasImageTransformsInPlan(policy)) {
    return { ...DEFAULT_IMAGE_UPLOAD_PREFERENCES, format: 'original' }
  }

  const format = readHeaderValue(
    event,
    IMAGE_UPLOAD_FORMAT_HEADER,
    parseImageUploadFormat,
    'webp, png, jpeg or original',
  )
  const maxWidth = readHeaderValue(
    event,
    IMAGE_UPLOAD_MAX_WIDTH_HEADER,
    parseImageUploadMaxWidth,
    IMAGE_UPLOAD_MAX_WIDTHS.join(', '),
  )
  const quality = readHeaderValue(
    event,
    IMAGE_UPLOAD_QUALITY_HEADER,
    parseImageUploadQuality,
    `a whole number from ${IMAGE_UPLOAD_QUALITY_MIN} to `
    + `${IMAGE_UPLOAD_QUALITY_MAX}`,
  )
  const saved = await useDb().query.userSettings.findFirst({
    where: { userId },
    columns: {
      imageUploadFormat: true,
      imageUploadMaxWidth: true,
      imageUploadQuality: true,
    },
  })
  const defaults = resolveImageUploadPreferences(saved)

  return {
    format: format ?? defaults.format,
    maxWidth: maxWidth ?? defaults.maxWidth,
    quality: quality ?? defaults.quality,
  }
}

export interface UploadImageTransformInput {
  userId: number
  policy: FilePolicy
  fileName: string
  mediaType: string
  fileData: Uint8Array
  preferences: ImageUploadPreferences
  logger: LoggerLike
}

export interface UploadImageTransformResult {
  fileName: string
  mediaType: string
  fileData: Uint8Array
  transformed: boolean
}

function untransformed(
  input: UploadImageTransformInput,
): UploadImageTransformResult {
  return {
    fileName: input.fileName,
    mediaType: input.mediaType,
    fileData: input.fileData,
    transformed: false,
  }
}

async function runUploadTransform(
  fileData: Uint8Array,
  format: ConvertedImageUploadFormat,
  preferences: ImageUploadPreferences,
): Promise<Uint8Array> {
  const mediaType = IMAGE_UPLOAD_FORMAT_MEDIA_TYPES[format]
  const transformedImage = (
    await useImageTransform()
      .input(fileData as unknown as ReadableStream<Uint8Array>)
      .transform({
        width: preferences.maxWidth,
        fit: 'scale-down',
      })
      .output(format === 'png'
        ? { format: mediaType }
        : {
          format: mediaType,
          quality: preferences.quality,
          ...(format === 'jpeg' ? { background: '#FFFFFF' } : {}),
        })
  ).response()

  if (!transformedImage.body) {
    throw createError({
      message: 'Transform response body was empty',
      status: 500,
    })
  }

  return new Uint8Array(await new Response(
    transformedImage.body as unknown as ReadableStream<Uint8Array>,
  ).arrayBuffer())
}

/**
 * Scales an uploaded image down to the chosen width (800, 1600 or 2400 px)
 * and saves it in the chosen format and quality, taking one of the user's
 * transform slots and one of the shared monthly pool. `original`, a
 * non-image, or no slot left keeps the file as it is; a failed transform
 * gives the slots back and keeps it too, and so does a result that grew
 * past the per-message attachment limit (a PNG at 2400 px can be several
 * times its JPEG source). A transformed file gets the extension of its new
 * format.
 */
export async function transformUploadImage(
  input: UploadImageTransformInput,
): Promise<UploadImageTransformResult> {
  if (!input.mediaType.startsWith('image/')) {
    return untransformed(input)
  }

  const fileSize = input.fileData.byteLength
  const uploadAttributes = {
    fileName: input.fileName,
    fileType: input.mediaType,
  }

  const format = input.preferences.format

  if (format === 'original') {
    input.logger.set({
      upload: {
        operation: 'transform-skipped',
        fileSize,
        reason: 'original',
      },
      attributes: { upload: uploadAttributes },
    })

    return untransformed(input)
  }

  const reservation = await reserveImageTransformSlots(
    input.userId,
    input.policy,
  )

  if (!reservation.reserved) {
    input.logger.set({
      upload: {
        operation: 'transform-skipped',
        fileSize,
        reason: reservation.reason,
      },
      attributes: { upload: uploadAttributes },
    })

    return untransformed(input)
  }

  try {
    const fileData = await runUploadTransform(
      input.fileData,
      format,
      input.preferences,
    )

    if (
      fileData.byteLength > fileSize
      && fileData.byteLength > input.policy.maxMessageFilesBytes
    ) {
      throw new Error('Transformed image is over the attachment limit')
    }

    input.logger.set({
      upload: {
        format,
        maxWidth: input.preferences.maxWidth,
        quality: format === 'png' ? null : input.preferences.quality,
      },
    })

    return {
      fileName: replaceImageExtension(input.fileName, format),
      mediaType: IMAGE_UPLOAD_FORMAT_MEDIA_TYPES[format],
      fileData,
      transformed: true,
    }
  } catch (exception) {
    await releaseImageTransformSlots(input.userId)
    input.logger.set({
      upload: {
        operation: 'transform-fallback',
        fileSize,
      },
      attributes: {
        upload: {
          ...uploadAttributes,
          error: exceptionMessage(exception),
        },
      },
    })

    return untransformed(input)
  }
}
