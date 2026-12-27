import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { collectImageIds, parseDocumentSpec } from '@besidka/doc-renderer/spec'
import {
  getOwnedDocument,
  readDocumentSpec,
} from '~~/server/utils/documents/store'
import {
  createInvalidSpecError,
  parseStoredSpec,
} from '~~/server/utils/documents/stored-spec'
import {
  createDocumentNotFoundError,
  parseDocumentIdParam,
  parseSessionUserId,
} from '~~/server/utils/documents/route'
import { resolveOwnedImageFiles } from '~~/server/utils/documents/images'
import { requireFeature } from '~~/server/utils/features/guards'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * The images a document's spec shows, as `/files/<storageKey>` URLs keyed by
 * the spec's `fileId`, so the outline preview can show them. Only the
 * owner's PNG and JPEG files count, with the same Google rule as a render:
 * a Google copy or a marked file only for a document with the derived mark.
 * A file that is gone is left out, and the preview keeps its placeholder.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, 'documents', null)

  const documentId = parseDocumentIdParam(event)
  const userId = parseSessionUserId(session)
  const db = useDb()
  const row = await getOwnedDocument(db, userId, documentId)

  if (!row) {
    throw createDocumentNotFoundError()
  }

  await requireFeature(event, 'documents', row.organizationId)

  if (row.specR2Key === null) {
    throw createError({
      message: 'The document spec is gone',
      status: 410,
      why: 'The document has no stored spec',
      fix: 'Ask for the document again',
    })
  }

  const specText = await readDocumentSpec(row.specR2Key)
  const parsed = specText === null
    ? null
    : parseDocumentSpec(parseStoredSpec(specText))

  if (!parsed?.ok) {
    throw createInvalidSpecError()
  }

  const fileIds = collectImageIds(parsed.spec)
  const { files } = fileIds.length > 0
    ? await resolveOwnedImageFiles(db, userId, fileIds, {
      spaceId: row.organizationId,
      allowGoogleContent: row.googleDerivedAt !== null,
    })
    : { files: [] }

  logger.set({
    userId,
    attributes: {
      documents: {
        operation: 'images',
        images: fileIds.length,
        found: files.length,
      },
    },
  })
  applyResponseHeaders(event, { 'Cache-Control': 'private, no-store' })

  return {
    images: Object.fromEntries(files.map((file) => {
      return [file.id, `/files/${file.storageKey}`]
    })),
  }
})
