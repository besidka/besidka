import { and, eq, inArray, like, notInArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { DOCUMENT_MEDIA_TYPES } from '#shared/utils/documents'
import { GOOGLE_EXTERNAL_SOURCES } from '#shared/utils/google-data-policy'
import {
  isFileLinkedToKnowledgeSql,
  isFileNotLinkedToKnowledgeSql,
} from '~~/server/utils/knowledge/linked-files'

export const filesSourceFilters = [
  'all',
  'upload',
  'assistant',
  'project',
  'library',
  'google',
] as const

export type FilesSourceFilter = typeof filesSourceFilters[number]

/**
 * Images connectors returned in chats (`source = 'connector'`) belong to
 * their chat, and a profile photo (`source = 'avatar'`) belongs to the
 * profile: no file list shows them, for every source. They still count
 * toward storage. Connector images are deleted from the Storage page or
 * with their chat, a profile photo from the profile.
 */
const isListedFile = notInArray(schema.files.source, ['connector', 'avatar'])

function getSourceOnlyCondition(source: FilesSourceFilter) {
  const isNotLinked = isFileNotLinkedToKnowledgeSql(schema.files.id)

  switch (source) {
    case 'project':
      return isFileLinkedToKnowledgeSql(schema.files.id)
    case 'library':
      return eq(schema.files.source, 'upload')
    case 'google':
      return and(
        eq(schema.files.source, 'upload'),
        inArray(schema.files.externalSource, GOOGLE_EXTERNAL_SOURCES),
      )
    case 'upload':
    case 'assistant':
      return and(eq(schema.files.source, source), isNotLinked)
    default:
      return isNotLinked
  }
}

export function getFilesSourceCondition(source: FilesSourceFilter) {
  return and(isListedFile, getSourceOnlyCondition(source))
}

export const filesKindFilters = ['image', 'document'] as const

export type FilesKindFilter = typeof filesKindFilters[number]

const documentMediaTypes = Object.values(DOCUMENT_MEDIA_TYPES)

export function getFilesKindCondition(kind: FilesKindFilter | undefined) {
  switch (kind) {
    case 'image':
      return like(schema.files.type, 'image/%')
    case 'document':
      return inArray(schema.files.type, documentMediaTypes)
    default:
      return undefined
  }
}
