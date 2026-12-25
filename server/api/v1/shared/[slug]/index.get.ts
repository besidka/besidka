import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import { createError } from 'evlog'
import { resolveActiveShareBySlug } from '~~/server/utils/chats/share'
import {
  dropEmptyUserMessages,
  filterPublicParts,
  withoutResearchUsage,
} from '~~/server/utils/chats/share-public-parts'
import { resolveSharedDocumentParts } from '~~/server/utils/documents/share'
import {
  hideFileParts,
  rewriteShareFileParts,
} from '~~/server/utils/files/rewrite-share-file-urls'
import {
  buildSharedAvatarPath,
  hasShareableAvatar,
} from '~~/server/utils/shared/author-avatar'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'

const paramsRules = z.object({
  slug: z.string().nonempty(),
})

export default defineEventHandler(async (event) => {
  const params = paramsRules.safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const share = await resolveActiveShareBySlug(params.data.slug)

  if (!share) {
    throw createError({
      message: 'Shared chat not found',
      status: 404,
    })
  }

  const chat = await useDb().query.chats.findFirst({
    where: { id: share.chatId },
    columns: {
      title: true,
    },
    with: {
      user: {
        columns: {
          name: true,
          image: true,
        },
      },
      messages: {
        columns: {
          id: true,
          publicId: true,
          role: true,
          parts: true,
          reasoning: true,
          createdAt: true,
          usage: true,
          ...(share.showMetadata ? { tools: true } : {}),
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Shared chat not found',
      status: 404,
    })
  }

  const persistedMessages = chat.messages
    .filter((message) => {
      return isPersistedMessageRole(message.role)
    })
    .map((message) => {
      return {
        id: message.publicId ?? message.id,
        role: message.role,
        parts: message.parts,
        reasoning: message.reasoning,
        createdAt: message.createdAt,
        usage: message.usage,
        ...(share.showMetadata && 'tools' in message
          ? { tools: message.tools }
          : {}),
      }
    })

  const publicMessages = dropEmptyUserMessages(
    filterPublicParts(persistedMessages.map(withoutResearchUsage)),
  )

  const messagesWithResolvedFiles = share.showFiles
    ? await rewriteShareFileParts(publicMessages, share.id)
    : hideFileParts(publicMessages)

  const messagesWithResolvedDocuments = await resolveSharedDocumentParts(
    messagesWithResolvedFiles,
    {
      shareId: share.id,
      chatId: share.chatId,
      showFiles: share.showFiles,
    },
  )

  const messages = messagesWithResolvedDocuments.map((message) => {
    return {
      id: message.id,
      role: message.role,
      parts: message.parts,
      reasoning: message.reasoning,
      ...(share.showMetadata
        ? {
          createdAt: message.createdAt,
          usage: message.usage ?? undefined,
          tools: message.tools,
        }
        : {}),
    }
  })

  const author = share.showAuthorAvatar
    ? {
      name: chat.user.name,
      image: hasShareableAvatar(chat.user.image)
        ? buildSharedAvatarPath(params.data.slug)
        : null,
    }
    : null

  return {
    title: chat.title,
    indexable: share.indexable,
    showFiles: share.showFiles,
    showMetadata: share.showMetadata,
    showAuthorAvatar: share.showAuthorAvatar,
    allowBranch: share.allowBranch,
    author,
    messages,
  }
})
