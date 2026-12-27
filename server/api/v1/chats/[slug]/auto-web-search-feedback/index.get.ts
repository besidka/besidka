import { createError } from 'evlog'
import { and, eq } from 'drizzle-orm'
import { defineEventHandler } from 'nuxt/server'
import type {
  AutoWebSearchFeedbackVerdict,
} from '#shared/utils/auto-web-search'
import * as schema from '~~/server/db/schema'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { requireFeature } from '~~/server/utils/features/guards'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * GET /chats/:slug/auto-web-search-feedback
 *
 * The owner's answers to the skip question in this chat, keyed by
 * assistant message id (BES-548).
 */
export default defineEventHandler(async (event) => {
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

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)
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

  const rows = await db.select({
    messageId: schema.autoWebSearchFeedback.messageId,
    verdict: schema.autoWebSearchFeedback.verdict,
  })
    .from(schema.autoWebSearchFeedback)
    .where(and(
      eq(schema.autoWebSearchFeedback.userId, userId),
      eq(schema.autoWebSearchFeedback.chatId, chat.id),
    ))
  const verdicts: Record<string, AutoWebSearchFeedbackVerdict> = {}

  for (const row of rows) {
    verdicts[row.messageId] = row.verdict
  }

  return { verdicts }
})
