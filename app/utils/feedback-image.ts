import {
  FEEDBACK_IMAGE_MAX_BYTES,
  FEEDBACK_IMAGE_MAX_SIDE,
  FEEDBACK_SOURCE_IMAGE_MAX_BYTES,
  formatFeedbackImageMaxSize,
  isFeedbackImageMediaType,
} from '#shared/utils/feedback'

const WEBP_QUALITY = 0.85

const JPEG_QUALITY = 0.9

export class FeedbackImageError extends Error {}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mediaType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, mediaType, quality)
  })
}

function toFileName(name: string, mediaType: string): string {
  const extension = mediaType === 'image/webp' ? 'webp' : 'jpg'
  const baseName = name.replace(/\.[^.]+$/, '') || 'Screenshot'

  return `${baseName}.${extension}`
}

/**
 * Checks a picked, dropped or pasted screenshot before it is converted:
 * PNG, JPEG or WebP, at most 20 MB. Returns the error text, or null.
 */
export function checkFeedbackImageSource(file: File): string | null {
  const name = file.name || 'Pasted image'

  if (!isFeedbackImageMediaType(file.type)) {
    return `"${name}" is not a PNG, JPEG or WebP image.`
  }

  if (file.size > FEEDBACK_SOURCE_IMAGE_MAX_BYTES) {
    return `"${name}" is larger than 20 MB.`
  }

  return null
}

/**
 * Draws the screenshot on a canvas and encodes it again as WebP (JPEG when
 * the browser cannot encode WebP, as in Safari), with the longest side at
 * most 2560 px. This drops location and camera data, turns the image
 * upright, keeps one frame of an animation and shrinks phone photos.
 */
export async function convertFeedbackImage(file: File): Promise<File> {
  const name = file.name || 'Pasted image'
  let bitmap: ImageBitmap

  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new FeedbackImageError(`"${name}" could not be opened as an image.`)
  }

  try {
    const ratio = Math.min(
      1,
      FEEDBACK_IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height),
    )
    const width = Math.max(1, Math.round(bitmap.width * ratio))
    const height = Math.max(1, Math.round(bitmap.height * ratio))
    const canvas = document.createElement('canvas')

    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      throw new FeedbackImageError(`"${name}" could not be opened as an image.`)
    }

    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)

    let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY)

    if (!blob || blob.type !== 'image/webp') {
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#FFFFFF'
      context.fillRect(0, 0, width, height)
      blob = await canvasToBlob(canvas, 'image/jpeg', JPEG_QUALITY)
    }

    if (!blob) {
      throw new FeedbackImageError(`"${name}" could not be opened as an image.`)
    }

    if (blob.size > FEEDBACK_IMAGE_MAX_BYTES) {
      throw new FeedbackImageError(
        `"${name}" is larger than ${formatFeedbackImageMaxSize()} after `
        + 'conversion. Crop it or attach a smaller image.',
      )
    }

    const mediaType = blob.type || 'image/jpeg'

    return new File([blob], toFileName(name, mediaType), { type: mediaType })
  } finally {
    bitmap.close()
  }
}
