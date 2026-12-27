import { defineEventHandler } from 'nuxt/server'
import { getOwnedDocument } from '~~/server/utils/documents/store'
import {
  getDocumentRootId,
  listDocumentVersions,
} from '~~/server/utils/documents/revisions'
import {
  createDocumentNotFoundError,
  parseDocumentIdParam,
  parseSessionUserId,
} from '~~/server/utils/documents/route'
import { requireFeature } from '~~/server/utils/features/guards'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * The versions of the owner's document that the preview panel switches
 * between: id, version number, format, title and status of each, oldest
 * first. Any version's id names the same list.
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

  const versions = await listDocumentVersions(db, {
    userId,
    rootDocumentId: getDocumentRootId(row),
  })

  logger.set({
    userId,
    attributes: {
      documents: { operation: 'versions', versions: versions.length },
    },
  })
  applyResponseHeaders(event, { 'Cache-Control': 'private, no-store' })

  return { versions }
})
