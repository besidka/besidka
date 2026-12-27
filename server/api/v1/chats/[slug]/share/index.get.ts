import { createError } from 'evlog'
import {
  chatUsedConnector,
  enumerateChatFileIds,
  getActiveShareForChat,
} from '~~/server/utils/chats/share'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'
import {
  isShareVisibleForGoogleData,
  listChatGoogleItemNames,
} from '~~/server/utils/google/data-guard'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const paramsRules = z.object({
  slug: z.ulid(),
})

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const params = paramsRules.safeParse(getDecodedRouterParams(event))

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

  const userId = parseInt(session.user.id)

  logger.set({ userId, chatSlug: params.data.slug })

  const chat = await useDb().query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      googleDataAt: true,
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  const fileIds = await enumerateChatFileIds(chat.id, userId)
  const hasFiles = fileIds.length > 0
  const usedConnector = await chatUsedConnector(chat.id)
  const holdsGoogleData = !!chat.googleDataAt
  const googleItems = holdsGoogleData
    ? await listChatGoogleItemNames({ db: useDb(), userId, chatId: chat.id })
    : []

  const share = await getActiveShareForChat(chat.id)

  if (!share) {
    return {
      share: null,
      hasFiles,
      usedConnector,
      holdsGoogleData,
      googleItems,
    }
  }

  const siteUrl = resolveRequestPublicOrigin(event)

  return {
    hasFiles,
    usedConnector,
    holdsGoogleData,
    googleItems,
    share: {
      googleOptInNeeded: !isShareVisibleForGoogleData({
        googleDataAt: chat.googleDataAt,
        googleOptInAt: share.googleOptInAt,
      }),
      slug: share.slug,
      url: share.slug ? `${siteUrl}/shared/${share.slug}` : null,
      expiresAt: share.expiresAt,
      indexable: share.indexable && !holdsGoogleData,
      showFiles: share.showFiles,
      showMetadata: share.showMetadata,
      showAuthorAvatar: share.showAuthorAvatar,
      allowBranch: share.allowBranch,
    },
  }
})
