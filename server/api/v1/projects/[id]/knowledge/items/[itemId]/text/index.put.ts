import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  knowledgeReadTextSchema,
} from '#shared/utils/project-knowledge-schemas'
import { resolveKnowledgeItem } from '~~/server/utils/knowledge/access'
import {
  KNOWLEDGE_BODY_LIMITS,
  readCappedJsonBody,
} from '~~/server/utils/knowledge/body'
import { saveReadKnowledgeText } from '~~/server/utils/knowledge/ingest'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const access = await resolveKnowledgeItem(event, { isMutation: true })
  const body = await readCappedJsonBody(
    event,
    knowledgeReadTextSchema,
    KNOWLEDGE_BODY_LIMITS.itemText,
  )

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
      fix: 'Send the text that was read from the file',
    })
  }

  const { userId, projectId, projectPublicId, item } = access

  await requireLegalConsent(userId)

  logger.set({
    userId,
    projectId: projectPublicId,
    attributes: { knowledge: { itemId: item.id } },
  })

  return await saveReadKnowledgeText(
    { userId, projectId, logger },
    item,
    body.data.text,
  )
})
