import type { FilePolicy } from '#shared/types/files.d'

/**
 * What an uploaded image is saved as while the user's image transforms are
 * on. `original` keeps the file as it is and uses no transform. The chat
 * picker offers only the three converted formats; `original` is chosen on
 * the Storage page.
 */
export const IMAGE_UPLOAD_FORMATS = ['webp', 'png', 'jpeg', 'original'] as const

export type ImageUploadFormat = typeof IMAGE_UPLOAD_FORMATS[number]

export type ConvertedImageUploadFormat = Exclude<ImageUploadFormat, 'original'>

export const CHAT_IMAGE_UPLOAD_FORMATS: readonly ConvertedImageUploadFormat[]
  = ['webp', 'png', 'jpeg']

export const DEFAULT_IMAGE_UPLOAD_FORMAT: ImageUploadFormat = 'webp'

export const IMAGE_UPLOAD_FORMAT_HEADER = 'x-image-format'

export const IMAGE_UPLOAD_FORMAT_MEDIA_TYPES: Record<
  ConvertedImageUploadFormat,
  'image/webp' | 'image/png' | 'image/jpeg'
> = {
  webp: 'image/webp',
  png: 'image/png',
  jpeg: 'image/jpeg',
}

export const IMAGE_UPLOAD_FORMAT_LABELS: Record<ImageUploadFormat, string> = {
  webp: 'WebP',
  png: 'PNG',
  jpeg: 'JPEG',
  original: 'Original',
}

export function isImageUploadFormat(
  value: unknown,
): value is ImageUploadFormat {
  return typeof value === 'string'
    && (IMAGE_UPLOAD_FORMATS as readonly string[]).includes(value)
}

export function parseImageUploadFormat(
  value: unknown,
): ImageUploadFormat | null {
  return isImageUploadFormat(value) ? value : null
}

export function resolveSavedImageUploadFormat(
  value: unknown,
): ImageUploadFormat {
  return parseImageUploadFormat(value) ?? DEFAULT_IMAGE_UPLOAD_FORMAT
}

/**
 * True when an upload can still be transformed: transforms are on for the
 * user (no limit, or a positive one), lifetime slots are left, and the
 * shared monthly pool is not empty.
 */
export function canTransformImages(
  policy: Pick<
    FilePolicy,
    'imageTransformLimitTotal' | 'imageTransformUsedTotal'
  >,
  globalTransformRemainingMonth: number,
): boolean {
  if (globalTransformRemainingMonth <= 0) {
    return false
  }

  const limit = policy.imageTransformLimitTotal

  if (limit === null) {
    return true
  }

  return limit > 0 && policy.imageTransformUsedTotal < limit
}

/**
 * True when transforms are part of the user's plan at all, whether or not
 * slots are left.
 */
export function hasImageTransformsInPlan(
  policy: Pick<FilePolicy, 'imageTransformLimitTotal'>,
): boolean {
  return policy.imageTransformLimitTotal === null
    || policy.imageTransformLimitTotal > 0
}

const IMAGE_EXTENSION_PATTERN = /\.(?:jpe?g|png|webp)$/i

/**
 * Gives a transformed upload the extension of what it now holds, so
 * `photo.jpg` saved as WebP is `photo.webp`. Other extensions are kept and
 * the new one is added.
 */
export function replaceImageExtension(
  fileName: string,
  format: ConvertedImageUploadFormat,
): string {
  const extension = format === 'jpeg' ? 'jpg' : format
  const stem = fileName.replace(IMAGE_EXTENSION_PATTERN, '')

  return `${stem || 'image'}.${extension}`
}

/**
 * How wide a transformed upload may be. 800 px was the only size before
 * BES-525; text in screenshots needs more, so the default is 1600 px (the
 * Balanced preset). Narrower images are never enlarged.
 */
export const IMAGE_UPLOAD_MAX_WIDTHS = [800, 1600, 2400] as const

export type ImageUploadMaxWidth = typeof IMAGE_UPLOAD_MAX_WIDTHS[number]

export const DEFAULT_IMAGE_UPLOAD_MAX_WIDTH: ImageUploadMaxWidth = 1600

export const IMAGE_UPLOAD_QUALITY_MIN = 10
export const IMAGE_UPLOAD_QUALITY_MAX = 100
export const IMAGE_UPLOAD_QUALITY_STEP = 5
export const DEFAULT_IMAGE_UPLOAD_QUALITY = 85

export const IMAGE_UPLOAD_MAX_WIDTH_HEADER = 'x-image-max-width'
export const IMAGE_UPLOAD_QUALITY_HEADER = 'x-image-quality'

export interface ImageUploadPreferences {
  format: ImageUploadFormat
  maxWidth: ImageUploadMaxWidth
  quality: number
}

export const DEFAULT_IMAGE_UPLOAD_PREFERENCES: ImageUploadPreferences = {
  format: DEFAULT_IMAGE_UPLOAD_FORMAT,
  maxWidth: DEFAULT_IMAGE_UPLOAD_MAX_WIDTH,
  quality: DEFAULT_IMAGE_UPLOAD_QUALITY,
}

export function parseImageUploadMaxWidth(
  value: unknown,
): ImageUploadMaxWidth | null {
  const width = typeof value === 'string' ? Number(value) : value

  return (IMAGE_UPLOAD_MAX_WIDTHS as readonly unknown[]).includes(width)
    ? width as ImageUploadMaxWidth
    : null
}

export function parseImageUploadQuality(value: unknown): number | null {
  const quality = typeof value === 'string' && value.trim() !== ''
    ? Number(value)
    : value

  if (
    typeof quality !== 'number'
    || !Number.isInteger(quality)
    || quality < IMAGE_UPLOAD_QUALITY_MIN
    || quality > IMAGE_UPLOAD_QUALITY_MAX
  ) {
    return null
  }

  return quality
}

export function resolveImageUploadPreferences(saved: {
  imageUploadFormat?: unknown
  imageUploadMaxWidth?: unknown
  imageUploadQuality?: unknown
} | null | undefined): ImageUploadPreferences {
  return {
    format: parseImageUploadFormat(saved?.imageUploadFormat)
      ?? DEFAULT_IMAGE_UPLOAD_FORMAT,
    maxWidth: parseImageUploadMaxWidth(saved?.imageUploadMaxWidth)
      ?? DEFAULT_IMAGE_UPLOAD_MAX_WIDTH,
    quality: parseImageUploadQuality(saved?.imageUploadQuality)
      ?? DEFAULT_IMAGE_UPLOAD_QUALITY,
  }
}

export function isSameImageUploadPreferences(
  left: ImageUploadPreferences,
  right: ImageUploadPreferences,
): boolean {
  return left.format === right.format
    && left.maxWidth === right.maxWidth
    && left.quality === right.quality
}

/**
 * Short label for a set of choices, such as `PNG · 1600 px` or
 * `WebP · 1600 px · 90%`. Quality is left out for PNG, which is lossless.
 */
export function formatImageUploadPreferences(
  preferences: ImageUploadPreferences,
): string {
  if (preferences.format === 'original') {
    return IMAGE_UPLOAD_FORMAT_LABELS.original
  }

  const parts = [
    IMAGE_UPLOAD_FORMAT_LABELS[preferences.format],
    `${preferences.maxWidth} px`,
  ]

  if (preferences.format !== 'png') {
    parts.push(`${preferences.quality}%`)
  }

  return parts.join(' · ')
}

/**
 * Named sets of the three values, shown before the raw controls (BES-530).
 * They need no storage of their own: a saved set that matches one of them
 * shows as that preset, anything else as Custom. Balanced is the default.
 */
export const IMAGE_UPLOAD_PRESETS = ['small', 'balanced', 'sharp'] as const

export type ImageUploadPreset = typeof IMAGE_UPLOAD_PRESETS[number]

export const IMAGE_UPLOAD_PRESET_PREFERENCES: Record<
  ImageUploadPreset,
  ImageUploadPreferences
> = {
  small: { format: 'webp', maxWidth: 800, quality: 80 },
  balanced: { format: 'webp', maxWidth: 1600, quality: 85 },
  sharp: { format: 'webp', maxWidth: 2400, quality: 90 },
}

export const IMAGE_UPLOAD_PRESET_LABELS: Record<ImageUploadPreset, string> = {
  small: 'Small',
  balanced: 'Balanced',
  sharp: 'Sharp',
}

export function getImageUploadPreset(
  preferences: ImageUploadPreferences,
): ImageUploadPreset | null {
  return IMAGE_UPLOAD_PRESETS.find((preset) => {
    return isSameImageUploadPreferences(
      IMAGE_UPLOAD_PRESET_PREFERENCES[preset],
      preferences,
    )
  }) ?? null
}

/**
 * One sentence on what happens to the next uploaded image, such as
 * `Up to 1600 px wide, WebP at 85% quality.`
 */
export function describeImageUploadPreferences(
  preferences: ImageUploadPreferences,
): string {
  if (preferences.format === 'original') {
    return 'Kept exactly as you upload them.'
  }

  const size = `Up to ${preferences.maxWidth} px wide`
  const label = IMAGE_UPLOAD_FORMAT_LABELS[preferences.format]

  if (preferences.format === 'png') {
    return `${size}, ${label}.`
  }

  return `${size}, ${label} at ${preferences.quality}% quality.`
}
