import { and, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import * as schema from '~~/server/db/schema'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { resolveKnowledgeItem } from '~~/server/utils/knowledge/access'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isProjectOriginalFile } from '~~/server/utils/projects/files'

function createNoOriginalError() {
  return createError({
    message: 'The original file is not available',
    status: 404,
    why: 'This item keeps no original, or the file was deleted from your '
      + 'library',
    fix: 'Remove the item and add the file again',
  })
}

/**
 * Streams the stored original (a PDF or an image) of a knowledge item to a
 * person who can open the project, so the browser can turn its pages into
 * pictures for "Read with a model".
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const access = await resolveKnowledgeItem(event)
  const { actorId, projectPublicId, item } = access

  logger.set({
    userId: actorId,
    projectId: projectPublicId,
    attributes: { knowledge: { operation: 'original-read', itemId: item.id } },
  })

  if (item.fileId === null) {
    throw createNoOriginalError()
  }

  const file = await useDb()
    .select({
      storageKey: schema.files.storageKey,
      type: schema.files.type,
    })
    .from(schema.files)
    .where(and(
      sql`${schema.files.id} = ${item.fileId}`,
      isProjectOriginalFile(access),
    ))
    .get()
  const storageObject = file
    ? await useFileStorage().get(file.storageKey)
    : null

  if (!file || !storageObject) {
    throw createNoOriginalError()
  }

  applyResponseHeaders(event, {
    'Content-Type': file.type,
    'Content-Length': storageObject.size.toString(),
    'Cache-Control': 'private, no-store, max-age=0',
    'Content-Disposition': 'attachment',
    'X-Content-Type-Options': 'nosniff',
  })

  return storageObject.body
})
