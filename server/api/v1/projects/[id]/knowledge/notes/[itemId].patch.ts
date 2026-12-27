import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  knowledgeNoteUpdateSchema,
} from '#shared/utils/project-knowledge-schemas'
import {
  KNOWLEDGE_BODY_LIMITS,
  readCappedJsonBody,
} from '~~/server/utils/knowledge/body'
import { resolveKnowledgeItem } from '~~/server/utils/knowledge/access'
import { updateKnowledgeNote } from '~~/server/utils/knowledge/ingest'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const access = await resolveKnowledgeItem(event, { isMutation: true })
  const body = await readCappedJsonBody(
    event,
    knowledgeNoteUpdateSchema,
    KNOWLEDGE_BODY_LIMITS.note,
  )

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
      fix: 'Send at least one of title, body or description',
    })
  }

  const { userId, organizationId, projectId, projectPublicId, item } = access

  await requireLegalConsent(userId)

  logger.set({
    userId,
    projectId: projectPublicId,
    attributes: { knowledge: { itemId: item.id } },
  })

  return await updateKnowledgeNote(
    { userId, organizationId, projectId, logger },
    item,
    body.data,
  )
})
