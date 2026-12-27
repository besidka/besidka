import type { FileMetadata, FilePolicy, FileSource } from '#shared/types/files.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq } from 'drizzle-orm'
import {
  getPreferredFileExtension,
  normalizeMediaType,
} from '#shared/utils/files'
import { createError, useLogger } from 'evlog'
import type { GoogleExternalSource } from '#shared/utils/google-data-policy'
import * as schema from '~~/server/db/schema'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import { createStorageFullError } from '~~/server/utils/storage/errors'
import {
  WORKBOOK_MAP_TEXT_VERSION,
  isOfficeMediaType,
} from '#shared/utils/office-files'
import type { WorkbookTextSummary } from '#shared/utils/office-files'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { extractAndStoreOfficeText } from '~~/server/utils/files/office-text'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
} from '~~/server/utils/files/file-governance'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type StoragePutResponse = Awaited<
  ReturnType<ReturnType<typeof useFileStorage>['put']>
>

export interface PersistFileInput {
  userId: number
  /** The space of the chat, the project or the request. Null is personal. */
  organizationId: SpaceId
  fileName: string
  mediaType: string
  fileData: Uint8Array
  quotaSizeBytes?: number
  source?: FileSource
  /**
   * A deterministic R2 key instead of a random one. When the row insert
   * fails because another row already has this key, the object is left in
   * place for that row and a `storage_key_taken` error is thrown.
   */
  storageKey?: string
  originMessageId?: number | null
  originProvider?: string | null
  originModel?: string | null
  generationCost?: number | null
  googleDerivedAt?: Date | null
  externalSource?: GoogleExternalSource | null
  externalId?: string | null
  externalModifiedAt?: Date | null
  /**
   * Marks the stored bytes as the workbook map of a Google Sheet: the row is
   * written with a ready text status, the text size and the workbook map
   * text version, which is how every reader tells it from other Markdown.
   */
  workbookMap?: { summary: WorkbookTextSummary }
  /**
   * Keeps the file out of retention: it never expires (a profile photo).
   */
  neverExpires?: boolean
  logger?: LoggerLike
  policy?: FilePolicy
  totalFilesSize?: number
}

export type PersistedFile = Pick<
  FileMetadata,
  'id'
  | 'storageKey'
  | 'name'
  | 'size'
  | 'type'
  | 'source'
  | 'expiresAt'
> & Partial<Pick<
  FileMetadata,
  | 'textStatus'
  | 'textBytes'
  | 'textVersion'
  | 'textOmittedMedia'
  | 'textOmittedCharts'
>> & {
  workbookSummary?: WorkbookTextSummary | null
}

const MAX_LOGGED_EXTENSION_LENGTH = 16

export const STORAGE_KEY_TAKEN_CODE = 'storage_key_taken'

export function isStorageKeyTakenError(exception: unknown): boolean {
  return typeof exception === 'object'
    && exception !== null
    && (exception as { code?: unknown }).code === STORAGE_KEY_TAKEN_CODE
}

async function hasRowForStorageKey(
  db: ReturnType<typeof useDb>,
  storageKey: string,
): Promise<boolean> {
  try {
    const row = await db
      .select({ id: schema.files.id })
      .from(schema.files)
      .where(eq(schema.files.storageKey, storageKey))
      .get()

    return !!row
  } catch {
    return false
  }
}

/**
 * File names are user text, so the logs get only the extension and the name
 * length.
 */
export function describeFileNameForLog(fileName: string) {
  const dotIndex = fileName.lastIndexOf('.')
  const extension = dotIndex > 0 ? fileName.slice(dotIndex + 1) : ''
  const isLoggableExtension = extension.length > 0
    && extension.length <= MAX_LOGGED_EXTENSION_LENGTH

  return {
    fileExtension: isLoggableExtension ? extension.toLowerCase() : null,
    fileNameLength: fileName.length,
  }
}

export async function persistFile(
  input: PersistFileInput,
): Promise<PersistedFile> {
  const logger = input.logger || useLogger(useEvent())
  const db = useDb()
  const source = input.source || 'upload'
  const normalizedMediaType = normalizeMediaType(input.mediaType)
  const quotaSizeBytes = input.quotaSizeBytes ?? input.fileData.byteLength

  if (!normalizedMediaType) {
    throw createError({
      message: 'Invalid file media type',
      status: 400,
    })
  }

  const policy = input.policy
    ?? await getEffectiveUserFilePolicy(input.userId)
  const totalFilesSize = input.totalFilesSize
    ?? await getUserStorageUsageBytes(input.userId)
  const wouldExceed = totalFilesSize + quotaSizeBytes > policy.maxStorageBytes
  const expiresAt = input.neverExpires
    ? null
    : getExpiresAtByRetentionDays(policy.fileRetentionDays)

  if (wouldExceed) {
    throw createStorageFullError({
      usedBytes: totalFilesSize,
      totalBytes: policy.maxStorageBytes,
    })
  }

  const fileExtension = getPreferredFileExtension(normalizedMediaType)
  const fileSize = input.fileData.byteLength
  let response: StoragePutResponse

  try {
    response = await useFileStorage().put(
      input.storageKey ?? `${crypto.randomUUID()}.${fileExtension}`,
      input.fileData,
      {
        httpMetadata: {
          contentType: normalizedMediaType,
        },
        customMetadata: {
          name: input.fileName,
        },
      },
    )
  } catch (exception) {
    logger.set({
      filePersistence: {
        operation: 'r2-put',
        fileSize,
        source,
      },
      attributes: {
        filePersistence: {
          ...describeFileNameForLog(input.fileName),
          mediaType: input.mediaType,
          error: exceptionMessage(exception),
        },
      },
    })

    throw createError({
      message: 'Failed to upload file',
      status: 500,
    })
  }

  if (!response.key) {
    throw createError({
      message: 'Failed to upload file',
      status: 500,
    })
  }

  let storedFile: PersistedFile | undefined

  try {
    storedFile = await db
      .insert(schema.files)
      .values({
        userId: input.userId,
        organizationId: input.organizationId,
        storageKey: response.key,
        name: input.fileName,
        type: normalizedMediaType,
        size: fileSize,
        source,
        expiresAt,
        originMessageId: input.originMessageId ?? null,
        originProvider: input.originProvider ?? null,
        originModel: input.originModel ?? null,
        generationCost: input.generationCost ?? null,
        googleDerivedAt: input.googleDerivedAt ?? null,
        externalSource: input.externalSource ?? null,
        externalId: input.externalId ?? null,
        externalModifiedAt: input.externalModifiedAt ?? null,
        ...(input.workbookMap
          ? {
            textStatus: 'ready' as const,
            textBytes: fileSize,
            textVersion: WORKBOOK_MAP_TEXT_VERSION,
          }
          : {}),
      })
      .returning({
        id: schema.files.id,
        storageKey: schema.files.storageKey,
        name: schema.files.name,
        size: schema.files.size,
        type: schema.files.type,
        source: schema.files.source,
        expiresAt: schema.files.expiresAt,
      })
      .get()
  } catch (exception) {
    logger.set({
      filePersistence: {
        operation: 'db-insert',
        fileSize,
        source,
      },
      attributes: {
        filePersistence: {
          ...describeFileNameForLog(input.fileName),
          mediaType: input.mediaType,
          error: exceptionMessage(exception),
        },
      },
    })

    if (input.storageKey && await hasRowForStorageKey(db, response.key)) {
      throw createError({
        message: 'A file with this storage key already exists',
        status: 409,
        code: STORAGE_KEY_TAKEN_CODE,
        why: 'Another request saved the same object first; its row owns it.',
      })
    }

    try {
      await useFileStorage().delete(response.key)
    } catch (rollbackException) {
      logger.set({
        filePersistence: {
          operation: 'r2-rollback',
          fileSize,
          source,
          key: response.key,
        },
        attributes: {
          filePersistence: {
            ...describeFileNameForLog(input.fileName),
            mediaType: input.mediaType,
            error: exceptionMessage(rollbackException),
          },
        },
      })
    }

    throw createError({
      message: 'Failed to upload file',
      status: 500,
    })
  }

  if (!storedFile) {
    throw createError({
      message: 'Failed to upload file',
      status: 500,
    })
  }

  const updatedStorageUsage = await getUserStorageUsageBytes(input.userId)
  const isOverQuotaAfterInsert = (
    updatedStorageUsage > policy.maxStorageBytes
  )

  if (isOverQuotaAfterInsert) {
    await rollbackPersistedFile({
      db,
      userId: input.userId,
      fileId: storedFile.id,
      storageKey: response.key,
      fileName: input.fileName,
      mediaType: input.mediaType,
      fileSize,
      source,
      logger,
    })

    throw createStorageFullError({
      usedBytes: updatedStorageUsage,
      totalBytes: policy.maxStorageBytes,
    })
  }

  await invalidateStorageCache(input.userId)

  if (input.workbookMap) {
    return {
      ...storedFile,
      textStatus: 'ready',
      textBytes: fileSize,
      textVersion: WORKBOOK_MAP_TEXT_VERSION,
      workbookSummary: input.workbookMap.summary,
    }
  }

  if (!isOfficeMediaType(normalizedMediaType)) {
    return storedFile
  }

  const textState = await extractAndStoreOfficeText({
    fileId: storedFile.id,
    userId: input.userId,
    storageKey: response.key,
    mediaType: normalizedMediaType,
    bytes: input.fileData,
    logger,
  })

  return {
    ...storedFile,
    textStatus: textState?.textStatus ?? null,
    textBytes: textState?.textBytes ?? null,
    textVersion: textState?.textVersion ?? null,
    textOmittedMedia: textState?.textOmittedMedia ?? null,
    textOmittedCharts: textState?.textOmittedCharts ?? null,
    workbookSummary: textState?.workbookSummary ?? null,
  }
}

interface RollbackPersistedFileInput {
  db: ReturnType<typeof useDb>
  userId: number
  fileId: string
  storageKey: string
  fileName: string
  mediaType: string
  fileSize: number
  source: FileSource
  logger: LoggerLike
}

async function rollbackPersistedFile(
  input: RollbackPersistedFileInput,
): Promise<void> {
  try {
    await input.db
      .delete(schema.files)
      .where(and(
        eq(schema.files.id, input.fileId),
        eq(schema.files.userId, input.userId),
      ))
  } catch (exception) {
    input.logger.set({
      filePersistence: {
        operation: 'quota-db-rollback',
        fileSize: input.fileSize,
        source: input.source,
        key: input.storageKey,
      },
      attributes: {
        filePersistence: {
          ...describeFileNameForLog(input.fileName),
          mediaType: input.mediaType,
          error: exceptionMessage(exception),
        },
      },
    })

    throw createError({
      message: 'Failed to upload file',
      status: 500,
    })
  }

  try {
    await useFileStorage().delete(input.storageKey)
  } catch (exception) {
    input.logger.set({
      filePersistence: {
        operation: 'quota-r2-rollback',
        fileSize: input.fileSize,
        source: input.source,
        key: input.storageKey,
      },
      attributes: {
        filePersistence: {
          ...describeFileNameForLog(input.fileName),
          mediaType: input.mediaType,
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

function getExpiresAtByRetentionDays(
  retentionDays: number | null,
): Date | null {
  if (retentionDays === null) {
    return null
  }

  return new Date(
    Date.now() + retentionDays * 24 * 60 * 60 * 1000,
  )
}
