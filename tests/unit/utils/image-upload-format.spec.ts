import { describe, expect, it } from 'vitest'
import {
  DEFAULT_IMAGE_UPLOAD_PREFERENCES,
  IMAGE_UPLOAD_PRESET_PREFERENCES,
  canTransformImages,
  describeImageUploadPreferences,
  getImageUploadPreset,
  formatImageUploadPreferences,
  hasImageTransformsInPlan,
  isSameImageUploadPreferences,
  parseImageUploadFormat,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
  replaceImageExtension,
  resolveImageUploadPreferences,
} from '#shared/utils/image-upload-format'

describe('image upload format', () => {
  it('parses only the known formats', () => {
    expect(parseImageUploadFormat('png')).toBe('png')
    expect(parseImageUploadFormat('original')).toBe('original')
    expect(parseImageUploadFormat('gif')).toBeNull()
    expect(parseImageUploadFormat(null)).toBeNull()
  })

  it('parses only the offered widths, from a number or a header', () => {
    expect(parseImageUploadMaxWidth(1600)).toBe(1600)
    expect(parseImageUploadMaxWidth('2400')).toBe(2400)
    expect(parseImageUploadMaxWidth(1000)).toBeNull()
    expect(parseImageUploadMaxWidth('')).toBeNull()
  })

  it('parses a whole quality from 10 to 100', () => {
    expect(parseImageUploadQuality(10)).toBe(10)
    expect(parseImageUploadQuality('100')).toBe(100)
    expect(parseImageUploadQuality(9)).toBeNull()
    expect(parseImageUploadQuality(101)).toBeNull()
    expect(parseImageUploadQuality(50.5)).toBeNull()
    expect(parseImageUploadQuality(' ')).toBeNull()
  })

  it('fills unset or invalid saved values with the defaults', () => {
    expect(resolveImageUploadPreferences(null))
      .toEqual(DEFAULT_IMAGE_UPLOAD_PREFERENCES)
    expect(resolveImageUploadPreferences({
      imageUploadFormat: 'jpeg',
      imageUploadMaxWidth: 999,
      imageUploadQuality: 60,
    })).toEqual({ format: 'jpeg', maxWidth: 1600, quality: 60 })
  })

  it('compares every field', () => {
    expect(isSameImageUploadPreferences(
      DEFAULT_IMAGE_UPLOAD_PREFERENCES,
      { ...DEFAULT_IMAGE_UPLOAD_PREFERENCES },
    )).toBe(true)
    expect(isSameImageUploadPreferences(
      DEFAULT_IMAGE_UPLOAD_PREFERENCES,
      { ...DEFAULT_IMAGE_UPLOAD_PREFERENCES, quality: 90 },
    )).toBe(false)
  })

  it('labels the choices and leaves quality out for PNG', () => {
    expect(formatImageUploadPreferences({
      format: 'webp',
      maxWidth: 1600,
      quality: 90,
    })).toBe('WebP · 1600 px · 90%')
    expect(formatImageUploadPreferences({
      format: 'png',
      maxWidth: 2400,
      quality: 90,
    })).toBe('PNG · 2400 px')
    expect(formatImageUploadPreferences({
      format: 'original',
      maxWidth: 800,
      quality: 85,
    })).toBe('Original')
  })

  it('renames a transformed file to its new extension', () => {
    expect(replaceImageExtension('photo.JPG', 'webp')).toBe('photo.webp')
    expect(replaceImageExtension('shot.png', 'jpeg')).toBe('shot.jpg')
    expect(replaceImageExtension('scan.heic', 'png')).toBe('scan.heic.png')
    expect(replaceImageExtension('.png', 'png')).toBe('image.png')
  })

  it('allows transforms only with slots left in the plan and the pool', () => {
    const vip = { imageTransformLimitTotal: 100, imageTransformUsedTotal: 3 }

    expect(canTransformImages(vip, 10)).toBe(true)
    expect(canTransformImages(vip, 0)).toBe(false)
    expect(canTransformImages({
      imageTransformLimitTotal: 100,
      imageTransformUsedTotal: 100,
    }, 10)).toBe(false)
    expect(canTransformImages({
      imageTransformLimitTotal: null,
      imageTransformUsedTotal: 5000,
    }, 1)).toBe(true)
    expect(canTransformImages({
      imageTransformLimitTotal: 0,
      imageTransformUsedTotal: 0,
    }, 10)).toBe(false)
  })

  it('tells whether transforms are in the plan at all', () => {
    expect(hasImageTransformsInPlan({ imageTransformLimitTotal: 0 }))
      .toBe(false)
    expect(hasImageTransformsInPlan({ imageTransformLimitTotal: null }))
      .toBe(true)
    expect(hasImageTransformsInPlan({ imageTransformLimitTotal: 1 }))
      .toBe(true)
  })

  it('defaults to the Balanced preset', () => {
    expect(DEFAULT_IMAGE_UPLOAD_PREFERENCES)
      .toEqual(IMAGE_UPLOAD_PRESET_PREFERENCES.balanced)
    expect(getImageUploadPreset(DEFAULT_IMAGE_UPLOAD_PREFERENCES))
      .toBe('balanced')
  })

  it('matches a preset only when all three values match', () => {
    expect(getImageUploadPreset({
      format: 'webp',
      maxWidth: 2400,
      quality: 90,
    })).toBe('sharp')
    expect(getImageUploadPreset({
      format: 'webp',
      maxWidth: 800,
      quality: 85,
    })).toBeNull()
    expect(getImageUploadPreset({
      format: 'png',
      maxWidth: 1600,
      quality: 85,
    })).toBeNull()
  })

  it('describes what the next upload becomes', () => {
    expect(describeImageUploadPreferences({
      format: 'webp',
      maxWidth: 1600,
      quality: 85,
    })).toBe('Up to 1600 px wide, WebP at 85% quality.')
    expect(describeImageUploadPreferences({
      format: 'png',
      maxWidth: 2400,
      quality: 85,
    })).toBe('Up to 2400 px wide, PNG.')
    expect(describeImageUploadPreferences({
      format: 'original',
      maxWidth: 800,
      quality: 85,
    })).toBe('Kept exactly as you upload them.')
  })
})
