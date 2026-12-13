import { describe, expect, it } from 'vitest'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'
import {
  STORAGE_CATEGORY_META,
  formatStorageCount,
  getStorageBadgeClass,
  getStorageProgressClass,
  getStorageProgressTone,
  isKnownStorageCategory,
} from '~/utils/storage-categories'

describe('storage categories', () => {
  it('describes every category with an icon and a label', () => {
    expect(Object.entries(STORAGE_CATEGORY_META).map(([id, meta]) => {
      return [id, meta.label, meta.icon]
    })).toEqual([
      ['aiImages', 'AI images', 'lucide:images'],
      ['uploads', 'Uploaded files', 'lucide:paperclip'],
      ['googleDrive', 'Google Drive copies', GOOGLE_DRIVE_ICON],
      ['generatedFiles', 'Generated files', 'lucide:file-text'],
      ['connectorImages', 'Connector images', 'lucide:plug'],
      ['profilePhoto', 'Profile photo', 'lucide:circle-user-round'],
      ['artifacts', 'Artifacts', 'lucide:app-window'],
      ['knowledge', 'Project knowledge', 'lucide:book-open'],
      ['skills', 'Skills', 'lucide:sparkles'],
    ])
  })

  it('recognizes only categories it knows how to show', () => {
    expect(isKnownStorageCategory('artifacts')).toBe(true)
    expect(isKnownStorageCategory('skills')).toBe(true)
    expect(isKnownStorageCategory('notes')).toBe(false)
    expect(isKnownStorageCategory('toString')).toBe(false)
  })

  it('pluralizes the count per category', () => {
    expect(formatStorageCount('uploads', 1)).toBe('1 file')
    expect(formatStorageCount('uploads', 0)).toBe('0 files')
    expect(formatStorageCount('knowledge', 2)).toBe('2 items')
    expect(formatStorageCount('aiImages', 1)).toBe('1 image')
    expect(formatStorageCount('skills', 1)).toBe('1 skill')
    expect(formatStorageCount('skills', 3)).toBe('3 skills')
  })

  it('picks the progress tone from the percentage', () => {
    expect(getStorageProgressTone(0)).toBe('default')
    expect(getStorageProgressTone(79)).toBe('default')
    expect(getStorageProgressTone(80)).toBe('warning')
    expect(getStorageProgressTone(99)).toBe('warning')
    expect(getStorageProgressTone(100)).toBe('error')
    expect(getStorageProgressTone(250)).toBe('error')
  })

  it('maps the tone to the daisyUI progress and badge classes', () => {
    expect(getStorageProgressClass(10)).toBe('')
    expect(getStorageProgressClass(85)).toBe('progress-warning')
    expect(getStorageProgressClass(100)).toBe('progress-error')
    expect(getStorageBadgeClass(10)).toBe('')
    expect(getStorageBadgeClass(85)).toBe('badge-warning')
    expect(getStorageBadgeClass(120)).toBe('badge-error')
  })
})
