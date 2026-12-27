import { createError } from 'evlog'
import { revokeChatShares } from '~~/server/utils/chats/share-management'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const bodyRules = z.object({
  chatIds: z.array(z.string().nonempty()).min(1).max(90),
})

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const body = await readValidatedBody(event, bodyRules.safeParse)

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
    chatIdsCount: body.data.chatIds.length,
  })

  const ownedChats = await db.query.chats.findMany({
    where: {
      userId,
      id: { in: body.data.chatIds },
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      slug: true,
    },
  })

  if (ownedChats.length === 0) {
    return { count: 0 }
  }

  const ownedChatIds = ownedChats.map(chat => chat.id)

  logger.set({
    attributes: {
      chatShareRevoke: {
        chatSlugs: ownedChats.map(chat => chat.slug),
      },
    },
  })

  const { deletedCount } = await revokeChatShares(db, userId, ownedChatIds)

  logger.set({ revokedCount: deletedCount })

  return { count: deletedCount }
})
