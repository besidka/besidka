import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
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

const MAX_TEXT_MEGABYTES = KNOWLEDGE_LIMITS.maxItemTextBytes / 1024 / 1024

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
      message: 'The text cannot be saved',
      status: 400,
      why: 'The text of one file must not be empty and can have at most '
        + `${MAX_TEXT_MEGABYTES} MB`,
      fix: 'Read the file again, or read fewer pages',
    })
  }

  const { userId, organizationId, projectId, projectPublicId, item } = access

  await requireLegalConsent(userId)

  logger.set({
    userId,
    projectId: projectPublicId,
    attributes: { knowledge: { itemId: item.id } },
  })

  return await saveReadKnowledgeText(
    { userId, organizationId, projectId, logger },
    item,
    body.data.text,
  )
})
