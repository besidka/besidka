import { createError } from 'evlog'
import { setChatPinnedAt } from '~~/server/utils/chats/lifecycle'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * Sets the pin the client asked for. A client that sends no `pinned` (a tab
 * opened before the update) still flips the stored state.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const body = await readValidatedBody(event, z.object({
    chatId: z.string().nonempty(),
    pinned: z.boolean().optional(),
  }).safeParse)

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

  logger.set({ userId, chatId: body.data.chatId })

  const chat = await db.query.chats.findFirst({
    where: {
      id: body.data.chatId,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      projectId: true,
      pinnedAt: true,
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  const isPinned = !!chat.pinnedAt
  const shouldPin = body.data.pinned ?? !isPinned

  if (shouldPin === isPinned) {
    return { pinnedAt: chat.pinnedAt }
  }

  const newPinnedAt = shouldPin ? new Date() : null

  await setChatPinnedAt(db, userId, chat, newPinnedAt)

  return { pinnedAt: newPinnedAt }
})
