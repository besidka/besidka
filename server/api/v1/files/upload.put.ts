import { createError } from 'evlog'
import { OFFICE_UPLOAD_MAX_BYTES } from '#shared/utils/office-files'
import {
  DEFAULT_IMAGE_UPLOAD_PREFERENCES,
} from '#shared/utils/image-upload-format'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
} from '~~/server/utils/files/file-governance'
import {
  resolveUploadImagePreferences,
  transformUploadImage,
} from '~~/server/utils/files/upload-image-transform'
import { persistFile } from '~~/server/utils/files/persist-file'
import { createStorageFullError } from '~~/server/utils/storage/errors'
import {
  assertUploadContentLength,
  decodeUploadFileName,
  readUploadBody,
} from '~~/server/utils/files/upload-request'
import {
  looksLikeOfficeUpload,
  resolveUploadFileType,
} from '~~/server/utils/files/upload-file-type'
import {
  assertOfficeContentLength,
  assertOfficeUploadBytes,
  createOfficeFileTooLargeError,
} from '~~/server/utils/files/office-upload-check'
import { defineEventHandler, getRequestHeader } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

/**
 * @example
 * const response = await $fetch('/api/v1/files/upload', {
 *   method: 'PUT',
 *   body: new FormData()
 *     .append('file', file)
 *     .append('transform', JSON.stringify({
 *       options: { width: 800, height: 600 },
 *       format: 'image/webp',
 *     })),
 *
 *  const { key } = response
 *
 * @returns {Promise<{ key: string }>}
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const fileType = getRequestHeader(event, 'content-type')
  const fileName = decodeUploadFileName(
    getRequestHeader(event, 'x-filename'),
  )

  const isOfficeWithoutType = !fileType
    && !!fileName
    && looksLikeOfficeUpload(fileName, fileType)

  if (!fileName || (!fileType && !isOfficeWithoutType)) {
    throw createError({
      message: 'Missing required headers',
      status: 400,
    })
  }

  const userId = parseInt(session.user.id)

  const organizationId = await resolveRequestSpace(event, userId)

  await requireLegalConsent(userId)

  const {
    mediaType: normalizedFileType,
    officeFormat,
  } = await resolveUploadFileType({
    event,
    fileName,
    declaredType: fileType,
    logger,
  })

  const [policy, totalFilesSize] = await Promise.all([
    getEffectiveUserFilePolicy(userId),
    getUserStorageUsageBytes(userId),
  ])

  const remainingStorageBytes = policy.maxStorageBytes - totalFilesSize

  const quota = {
    usedBytes: totalFilesSize,
    totalBytes: policy.maxStorageBytes,
  }

  const contentLength = assertUploadContentLength(
    getRequestHeader(event, 'content-length'),
    quota,
  )

  if (officeFormat) {
    assertOfficeContentLength(contentLength)
  }

  const fileBuffer = await readUploadBody(
    event.req.body,
    officeFormat
      ? Math.min(remainingStorageBytes, OFFICE_UPLOAD_MAX_BYTES)
      : remainingStorageBytes,
    quota,
    officeFormat ? createOfficeFileTooLargeError : undefined,
  )

  if (!fileBuffer.length) {
    throw createError({
      message: 'No file data provided',
      status: 400,
    })
  }

  if (officeFormat) {
    assertOfficeUploadBytes(fileName, officeFormat, fileBuffer)
  }

  const headerFileSize = Number(getRequestHeader(event, 'x-filesize') || 0)
  const parsedFileSize = fileBuffer.length

  if (headerFileSize > 0 && headerFileSize !== parsedFileSize) {
    logger.set({
      upload: {
        operation: 'size-mismatch',
        headerFileSize,
        actualFileSize: parsedFileSize,
      },
      attributes: {
        upload: {
          fileName,
          fileType,
        },
      },
    })
  }

  const wouldExceed = totalFilesSize + parsedFileSize > policy.maxStorageBytes

  if (wouldExceed) {
    throw createStorageFullError(quota)
  }

  const arrayBuffer = new ArrayBuffer(fileBuffer.length)
  const view = new Uint8Array(arrayBuffer)

  view.set(fileBuffer)

  const preferences = normalizedFileType.startsWith('image/')
    ? await resolveUploadImagePreferences(event, userId, policy)
    : { ...DEFAULT_IMAGE_UPLOAD_PREFERENCES, format: 'original' as const }
  const prepared = await transformUploadImage({
    userId,
    policy,
    fileName,
    mediaType: normalizedFileType,
    fileData: view,
    preferences,
    logger,
  })

  const storedFile = await persistFile({
    userId,
    organizationId,
    fileName: prepared.fileName,
    mediaType: prepared.mediaType,
    fileData: prepared.fileData,
    quotaSizeBytes: Math.max(parsedFileSize, prepared.fileData.byteLength),
    source: 'upload',
    logger,
    policy,
    totalFilesSize,
  })

  return storedFile
})
