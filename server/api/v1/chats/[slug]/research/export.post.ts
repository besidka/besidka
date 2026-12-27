import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  DOCUMENT_FEATURE_KEYS,
} from '#shared/utils/documents'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import { enforceDocumentRateLimit } from '~~/server/utils/documents/rate-limit'
import { requireFeature } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  exportReportToArtifact,
  exportReportToDocument,
} from '~~/server/utils/research/export/export-report'
import {
  readResearchReport,
} from '~~/server/utils/research/export/report-content'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const paramsSchema = z.object({
  slug: z.ulid(),
})

const bodySchema = z.object({
  messageId: z.string().min(1).max(64),
  target: z.enum(['pdf', 'docx', 'artifact']),
})

/**
 * Makes a copy of a finished research report as a document or an artifact.
 * No model is called, so it costs nothing. A second export of the same report
 * returns the copy that is already there.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, 'research.export', null)

  const params = paramsSchema.safeParse(getDecodedRouterParams(event))
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (params.error || body.error) {
    throw createError({
      message: 'Invalid request',
      status: 400,
      why: (params.error ?? body.error)?.message,
    })
  }

  const { messageId, target } = body.data
  const userId = parseInt(session.user.id)

  await enforceDocumentRateLimit(event, userId, 'render')

  const db = useDb()
  const chat = await db.query.chats.findFirst({
    where: { slug: params.data.slug, userId, RAW: isInReachableSpace },
    columns: {
      id: true,
      organizationId: true,
      title: true,
      googleDataAt: true,
    },
  })
  const message = chat
    ? await db.query.messages.findFirst({
      where: { chatId: chat.id, publicId: messageId, role: 'assistant' },
      columns: { parts: true, createdAt: true },
    })
    : undefined
  const report = message
    ? readResearchReport(message.parts, chat?.title)
    : null

  if (!chat || !message || !report) {
    throw createError({
      message: 'Research report not found',
      status: 404,
    })
  }

  const { organizationId } = chat

  await requireFeature(event, 'research.export', organizationId)

  if (target === 'artifact') {
    await requireFeature(event, 'artifacts', organizationId)
  } else {
    await requireFeature(event, 'documents', organizationId)
    await requireFeature(event, DOCUMENT_FEATURE_KEYS[target], organizationId)
  }

  logger.set({
    userId,
    chatId: chat.id,
    operation: 'research-export',
    attributes: { research: { exportTarget: target } },
  })

  const input = {
    db,
    userId,
    organizationId,
    chatId: chat.id,
    message: { publicId: messageId, createdAt: message.createdAt },
    report,
    isGoogleDerived: chat.googleDataAt !== null,
  }

  return target === 'artifact'
    ? await exportReportToArtifact({
      ...input,
      storage: useArtifactBlobStore(),
      logger,
    })
    : await exportReportToDocument(input, target)
})
