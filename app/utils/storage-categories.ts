import type { StorageCategoryId } from '#shared/types/files.d'
import { GOOGLE_DRIVE_ICON } from '#shared/utils/google-brand-icons'

export type StorageCategoryAction
  = | 'files-assistant'
    | 'files-upload'
    | 'connector-images-delete'
    | 'profile-photo'
    | 'artifacts'
    | 'projects'
    | 'skills'

export interface StorageCategoryMeta {
  label: string
  icon: string
  singular: string
  plural: string
  hint: string
  action: StorageCategoryAction
}

export const STORAGE_CATEGORY_META: Record<
  StorageCategoryId,
  StorageCategoryMeta
> = {
  aiImages: {
    label: 'AI images',
    icon: 'lucide:images',
    singular: 'image',
    plural: 'images',
    hint: 'Images the models generated for you',
    action: 'files-assistant',
  },
  uploads: {
    label: 'Uploaded files',
    icon: 'lucide:paperclip',
    singular: 'file',
    plural: 'files',
    hint: 'Files you attached or added to your library',
    action: 'files-upload',
  },
  googleDrive: {
    label: 'Google Drive copies',
    icon: GOOGLE_DRIVE_ICON,
    singular: 'copy',
    plural: 'copies',
    hint: 'Copies of the Google Drive files you picked',
    action: 'files-upload',
  },
  generatedFiles: {
    label: 'Generated files',
    icon: 'lucide:file-text',
    singular: 'file',
    plural: 'files',
    hint: 'Documents and other files the models created',
    action: 'files-assistant',
  },
  connectorImages: {
    label: 'Connector images',
    icon: 'lucide:plug',
    singular: 'image',
    plural: 'images',
    hint: 'Screenshots and other images your connectors returned, kept '
      + 'with their chats',
    action: 'connector-images-delete',
  },
  profilePhoto: {
    label: 'Profile photo',
    icon: 'lucide:circle-user-round',
    singular: 'photo',
    plural: 'photos',
    hint: 'The photo you uploaded for your profile',
    action: 'profile-photo',
  },
  artifacts: {
    label: 'Artifacts',
    icon: 'lucide:app-window',
    singular: 'artifact',
    plural: 'artifacts',
    hint: 'Every saved version of your artifacts',
    action: 'artifacts',
  },
  knowledge: {
    label: 'Project knowledge',
    icon: 'lucide:book-open',
    singular: 'item',
    plural: 'items',
    hint: 'Text extracted from your project files and notes',
    action: 'projects',
  },
  skills: {
    label: 'Skills',
    icon: 'lucide:sparkles',
    singular: 'skill',
    plural: 'skills',
    hint: 'Every saved version of your skills',
    action: 'skills',
  },
}

export function isKnownStorageCategory(
  id: string,
): id is StorageCategoryId {
  return Object.hasOwn(STORAGE_CATEGORY_META, id)
}

export function formatStorageCount(
  id: StorageCategoryId,
  count: number,
): string {
  const meta = STORAGE_CATEGORY_META[id]

  return `${count} ${count === 1 ? meta.singular : meta.plural}`
}

export function getStorageProgressTone(
  percentage: number,
): 'default' | 'warning' | 'error' {
  if (percentage >= 100) {
    return 'error'
  }

  return percentage >= 80 ? 'warning' : 'default'
}

const STORAGE_PROGRESS_CLASSES = {
  default: '',
  warning: 'progress-warning',
  error: 'progress-error',
} as const

const STORAGE_BADGE_CLASSES = {
  default: '',
  warning: 'badge-warning',
  error: 'badge-error',
} as const

export function getStorageProgressClass(percentage: number): string {
  return STORAGE_PROGRESS_CLASSES[getStorageProgressTone(percentage)]
}

export function getStorageBadgeClass(percentage: number): string {
  return STORAGE_BADGE_CLASSES[getStorageProgressTone(percentage)]
}
