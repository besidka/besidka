import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { AUTO_WEB_SEARCH_FEEDBACK_VERDICTS } from '#shared/utils/auto-web-search'
import {
  buildAutoWebSearchFeedbackRow,
  removeAutoWebSearchFeedback,
  saveAutoWebSearchFeedback,
} from '~~/server/utils/chats/auto-web-search-feedback'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireFeature } from '~~/server/utils/features/guards'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const bodySchema = z.object({
  messageId: z.string().min(1).max(64),
  verdict: z.enum(AUTO_WEB_SEARCH_FEEDBACK_VERDICTS).nullable(),
})

/**
 * POST /chats/:slug/auto-web-search-feedback
 *
 * Saves the owner's answer to the skip question for one assistant
 * reply that has an Auto web search outcome (BES-548), or removes it when
 * `verdict` is null. The stored row is built on the server from the reply's
 * usage, never from the client.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  await requireFeature(event, 'auto-web-search.feedback', null)

  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)

  logger.set({
    userId,
    chatSlug: params.data.slug,
    messageId: body.data.messageId,
    autoWebSearchFeedback: { verdict: body.data.verdict ?? 'removed' },
  })

  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  if (body.data.verdict === null) {
    await removeAutoWebSearchFeedback(db, userId, body.data.messageId)

    return { verdict: null }
  }

  const message = await db.query.messages.findFirst({
    where: {
      publicId: body.data.messageId,
      chatId: chat.id,
      role: 'assistant',
    },
    columns: {
      parts: true,
      usage: true,
    },
  })

  if (!message) {
    throw createError({
      message: 'Message not found',
      status: 404,
    })
  }

  const row = buildAutoWebSearchFeedbackRow({
    userId,
    chatId: chat.id,
    messageId: body.data.messageId,
    verdict: body.data.verdict,
    message,
  })

  if (!row) {
    throw createError({
      message: 'This reply has no Auto web search decision',
      status: 400,
    })
  }

  await saveAutoWebSearchFeedback(db, row)

  return { verdict: body.data.verdict }
})
