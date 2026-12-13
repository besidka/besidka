import type { AvatarCropSquare } from '~/utils/avatar-crop'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'

/**
 * The longest side of a photo saved without cropping. Larger photos are
 * scaled down in the browser, because phones cannot draw huge images on a
 * canvas.
 */
export const PROFILE_PHOTO_MAX_SIDE = 4096

/**
 * The side of the square the browser cuts when cropping. The server then
 * saves it as a 512 px WebP.
 */
export const PROFILE_PHOTO_CROP_SIDE = 1024

const ENCODE_QUALITY = 0.92

export interface PreparedProfilePhoto {
  file: File
  width: number
  height: number
}

export async function loadProfilePhotoBitmap(file: File): Promise<ImageBitmap> {
  return await createImageBitmap(file, { imageOrientation: 'from-image' })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mediaType: ProfileAvatarMediaType,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The photo could not be read'))

        return
      }

      resolve(blob)
    }, mediaType, mediaType === 'image/png' ? undefined : ENCODE_QUALITY)
  })
}

function toPhotoFileName(name: string, mediaType: string): string {
  const extension = mediaType === 'image/png'
    ? 'png'
    : mediaType === 'image/webp' ? 'webp' : 'jpg'
  const baseName = name.replace(/\.[^.]+$/, '') || 'photo'

  return `${baseName}.${extension}`
}

/**
 * Draws the photo on a canvas and encodes it again, so it is saved the way
 * the user sees it: turned upright, with no location or camera metadata.
 * With a crop it draws only that square, at most `PROFILE_PHOTO_CROP_SIDE`
 * px. A browser that cannot encode the type (WebP in Safari) gives PNG, and
 * the file is named after what it really holds. `maxSide` overrides the
 * longest side, for a second, smaller try when the file is too large.
 */
export async function prepareProfilePhoto(input: {
  bitmap: ImageBitmap
  fileName: string
  mediaType: ProfileAvatarMediaType
  crop?: AvatarCropSquare | null
  maxSide?: number
}): Promise<PreparedProfilePhoto> {
  const { bitmap, crop } = input
  const source = crop ?? {
    x: 0,
    y: 0,
    size: 0,
  }
  const sourceWidth = crop ? crop.size : bitmap.width
  const sourceHeight = crop ? crop.size : bitmap.height
  const maxSide = input.maxSide
    ?? (crop ? PROFILE_PHOTO_CROP_SIDE : PROFILE_PHOTO_MAX_SIDE)
  const ratio = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight))
  const width = Math.max(1, Math.round(sourceWidth * ratio))
  const height = Math.max(1, Math.round(sourceHeight * ratio))
  const canvas = document.createElement('canvas')

  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('The photo could not be read')
  }

  if (input.mediaType === 'image/jpeg') {
    context.fillStyle = '#FFFFFF'
    context.fillRect(0, 0, width, height)
  }

  context.imageSmoothingQuality = 'high'
  context.drawImage(
    bitmap,
    source.x,
    source.y,
    sourceWidth,
    sourceHeight,
    0,
    0,
    width,
    height,
  )

  const blob = await canvasToBlob(canvas, input.mediaType)
  const mediaType = blob.type || input.mediaType

  return {
    file: new File([blob], toPhotoFileName(input.fileName, mediaType), {
      type: mediaType,
    }),
    width,
    height,
  }
}
