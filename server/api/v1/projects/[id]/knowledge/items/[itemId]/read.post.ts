import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import type {
  KnowledgeReadingResponse,
} from '#shared/utils/project-knowledge-reading'
import {
  canReadKnowledgeItemWithModel,
  getKnowledgeReadingKind,
  knowledgeReadingRequestSchema,
} from '#shared/utils/project-knowledge-reading'
import { resolveKnowledgeItem } from '~~/server/utils/knowledge/access'
import {
  KNOWLEDGE_BODY_LIMITS,
  readCappedJsonBody,
} from '~~/server/utils/knowledge/body'
import {
  enforceKnowledgeReadingRateLimit,
  readKnowledgePages,
  resolveKnowledgeReadingTarget,
} from '~~/server/utils/knowledge/reading'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'

/**
 * Reads up to four page pictures of a scanned PDF, or one image, with a
 * vision model on the user's own key, or on the key of the organization. The
 * user starts every run; nothing calls this route by itself. The answer goes
 * back to the browser, which saves the assembled text with `PUT text`.
 * Pictures and text are never stored or logged here: the wide event carries
 * ids, counts, tokens and cost.
 */
export default defineEventHandler(async (
  event,
): Promise<KnowledgeReadingResponse> => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const access = await resolveKnowledgeItem(event, { role: 'edit' })
  const { actorId, organizationId, projectPublicId, item } = access
  const keyScope = spaceKeyScope(actorId, organizationId, 'files')
  const legalConsent = await requireLegalConsent(actorId)

  await enforceKnowledgeReadingRateLimit(actorId, event)

  const body = await readCappedJsonBody(
    event,
    knowledgeReadingRequestSchema,
    KNOWLEDGE_BODY_LIMITS.readingPages,
  )

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
      fix: 'Send one to four JPEG pages and a model',
    })
  }

  if (!canReadKnowledgeItemWithModel(item)) {
    throw createError({
      message: 'A model cannot read this item',
      status: 422,
      why: 'Only an image, or a PDF that has no text of its own, can be '
        + 'read by a model',
      fix: 'Refresh the project knowledge list',
    })
  }

  const kind = getKnowledgeReadingKind(item)
  const startedAt = Date.now()
  const readingLog: Record<string, unknown> = {
    operation: 'read-pages',
    itemId: item.id,
    kind,
    pages: body.data.pages.length,
    modelId: body.data.modelId,
    gatewayId: body.data.gatewayId ?? null,
  }

  logger.set({
    userId: actorId,
    projectId: projectPublicId,
    attributes: { knowledge: readingLog },
  })

  const target = await resolveKnowledgeReadingTarget({
    keyScope,
    modelId: body.data.modelId,
    gatewayId: body.data.gatewayId ?? null,
    legalConsent,
  }, logger)
  const result = await readKnowledgePages({
    keyScope,
    target,
    kind,
    pages: body.data.pages,
  }, logger)

  logger.set({
    attributes: {
      knowledge: {
        ...readingLog,
        providerId: target.providerId,
        failedPages: result.pages.filter(page => page.text === null).length,
        cutPages: result.pages.filter(page => page.isCut).length,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        costUsd: result.costUsd,
        durationMs: Date.now() - startedAt,
      },
    },
  })

  return { pages: result.pages, costUsd: result.costUsd }
})
