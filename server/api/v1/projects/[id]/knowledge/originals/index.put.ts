import { createError } from 'evlog'
import {
  defineEventHandler,
  getRequestHeader,
  setResponseStatus,
} from 'nuxt/server'
import { formatFileSize } from '#shared/utils/files'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import { resolveUploadFileType } from '~~/server/utils/files/upload-file-type'
import {
  decodeUploadFileName,
  readUploadBody,
} from '~~/server/utils/files/upload-request'
import { resolveGivenKnowledgeProject } from '~~/server/utils/knowledge/access'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  createOrganizationStorageFullError,
  loadOrganizationStorage,
} from '~~/server/utils/organizations/storage'
import { saveHeldFile } from '~~/server/utils/projects/files'

function createOriginalTooLargeError() {
  return createError({
    message: 'The file is too large',
    status: 413,
    why: 'A PDF or an image in a project can have at most '
      + `${formatFileSize(KNOWLEDGE_LIMITS.maxOriginalFileBytes)}`,
    fix: 'Make the file smaller and try again',
  })
}

/**
 * Uploads the original of a PDF or an image into a project whose files belong
 * to the organization (BES-823). It never enters the library of the person. It
 * is deleted after a day when no item uses it.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const access = await resolveGivenKnowledgeProject(event)
  const { actorId, organizationId, projectId, projectPublicId } = access

  logger.set({
    userId: actorId,
    projectId: projectPublicId,
    attributes: { knowledge: { operation: 'original-upload' } },
  })

  const name = decodeUploadFileName(getRequestHeader(event, 'x-filename'))

  if (!name) {
    throw createError({
      message: 'Missing required headers',
      status: 400,
      why: 'The x-filename header is empty',
      fix: 'Send the file name encoded with encodeURIComponent',
    })
  }

  await requireLegalConsent(actorId)

  const { mediaType } = await resolveUploadFileType({
    event,
    fileName: name,
    declaredType: getRequestHeader(event, 'content-type'),
    logger,
  })

  if (mediaType !== 'application/pdf' && !mediaType.startsWith('image/')) {
    throw createError({
      message: 'Only PDF and image files can be kept as originals',
      status: 400,
      fix: 'Send the extracted text without a file id',
    })
  }

  const storage = await loadOrganizationStorage(useDb(), organizationId)

  if (storage.usedBytes >= storage.totalBytes) {
    throw createOrganizationStorageFullError(storage)
  }

  const bytes = await readUploadBody(
    event.req.body,
    KNOWLEDGE_LIMITS.maxOriginalFileBytes,
    storage,
    createOriginalTooLargeError,
  )

  if (bytes.byteLength === 0) {
    throw createError({ message: 'No file data provided', status: 400 })
  }

  const file = await saveHeldFile(
    useDb(),
    { projectId, organizationId },
    {
      name,
      type: mediaType,
      size: bytes.byteLength,
      data: new Uint8Array(bytes),
    },
    logger,
  )

  setResponseStatus(event, 201)

  return { id: file.id, name: file.name, size: file.size, type: file.type }
})
