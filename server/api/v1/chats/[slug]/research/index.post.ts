import type { UIMessage } from 'ai'
import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import { createError } from 'evlog'
import {
  MAX_USER_MESSAGE_ID_LENGTH,
  userMessagePartsSchema,
} from '~~/server/utils/chats/request-schema'
import { persistUserMessage } from '~~/server/utils/chats/persist-user-message'
import { validateMessageFilePolicy } from '~~/server/utils/files/file-governance'
import {
  customResearchStartSchema,
  researchAnswersSchema,
} from '~~/server/utils/research/custom/request-schema'
import {
  prepareCustomResearch,
  startCustomResearch,
} from '~~/server/utils/research/custom/start'
import { assertNoGoogleDataForResearch } from '~~/server/utils/research/custom/google-data'
import { buildResearchChatContext } from '~~/server/utils/research/chat-context'
import {
  assertNoActiveResearchJob,
  getUserMessageText,
} from '~~/server/utils/research/job-claim'
import { startResearchJobForChat } from '~~/server/utils/research/start'
import {
  defineEventHandler,
  readValidatedBody,
} from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  assertGoogleDataRecipient,
  flagChatGoogleData,
  resolveSendGoogleContent,
} from '~~/server/utils/google/data-guard'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import { getModel } from '#shared/utils/model'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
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

  const body = await readValidatedBody(event, z.object({
    model: z.string().nonempty(),
    userMessage: z.object({
      id: z.string().nonempty().max(MAX_USER_MESSAGE_ID_LENGTH),
      parts: userMessagePartsSchema,
    }),
    answers: researchAnswersSchema.optional(),
    custom: customResearchStartSchema.optional(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const nonTextPartsCount = body.data.userMessage.parts.filter((part) => {
    return part?.type !== 'text'
  }).length

  if (nonTextPartsCount > 0) {
    throw createError({
      message: 'Deep research only supports text-only prompts for now.',
      status: 400,
      why: 'The message included attachments, which research models ignore.',
      fix: 'Remove the attachments and resend your research request.',
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  await requireLegalConsent(userId)

  const db = useDb()
  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      slug: true,
      projectId: true,
      organizationId: true,
      googleDataAt: true,
    },
    extras: chatMarkedOriginExtras(),
    with: {
      messages: {
        columns: {
          id: true,
          publicId: true,
          role: true,
          parts: true,
          tools: true,
          reasoning: true,
          createdAt: true,
        },
        orderBy: { id: 'asc' },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  logger.set({
    userId,
    chatId: chat.id,
    operation: 'research-start',
    hasAnswers: Boolean(body.data.answers?.length),
  })

  const previousMessages = chat.messages
    .filter((message) => {
      return isPersistedMessageRole(message.role)
    })
    .map(message => ({
      id: message.publicId ?? message.id,
      role: message.role,
      parts: message.parts,
      tools: message.tools,
      reasoning: message.reasoning,
    }))

  const chatHeldGoogleData = chatHoldsGoogleData({
    googleDataAt: chat.googleDataAt,
    messages: chat.messages,
    holdsMarkedOrigin: chat.holdsMarkedOrigin,
  })
  const sendGoogleContent = await resolveSendGoogleContent({
    db,
    userId,
    chatMessages: chat.messages,
    newMessageParts: body.data.userMessage.parts,
  })

  if (
    sendGoogleContent.holdsGoogleContent
    && (!chat.googleDataAt || sendGoogleContent.newMessage)
  ) {
    await flagChatGoogleData(db, chat.id, sendGoogleContent.newMessage)
  } else if (chat.holdsMarkedOrigin && !chat.googleDataAt) {
    await flagChatGoogleData(db, chat.id, false)
  }

  const holdsGoogleData = chatHeldGoogleData
    || sendGoogleContent.holdsGoogleContent

  if (body.data.custom) {
    assertNoGoogleDataForResearch(holdsGoogleData)
  } else {
    await assertGoogleDataRecipient({
      holdsGoogleData,
      db,
      scope: spaceKeyScope(userId, chat.organizationId),
      recipient: {
        providerId: getModel(body.data.model).provider?.id,
        modelId: body.data.model,
      },
      gatewaySafeguardsSent: false,
      site: 'deep-research',
      logger,
    })
  }

  await validateMessageFilePolicy(
    userId,
    chat.organizationId,
    body.data.userMessage.parts as UIMessage['parts'],
  )

  await assertNoActiveResearchJob(db, chat.id)

  const messageParts = body.data.userMessage.parts as UIMessage['parts']
  const chatContext = holdsGoogleData
    ? ''
    : buildResearchChatContext(chat.messages, getUserMessageText(messageParts))
  const customRequest = body.data.custom && {
    db,
    event,
    logger,
    userId,
    organizationId: chat.organizationId,
    model: body.data.model,
    options: body.data.custom,
    messageParts,
    answers: body.data.answers,
    chatContext,
  }
  const prepared = customRequest
    ? await prepareCustomResearch(customRequest)
    : undefined

  await persistUserMessage({
    db,
    event,
    logger,
    userId,
    chat: {
      id: chat.id,
      projectId: chat.projectId,
      messages: chat.messages,
    },
    previousMessages,
    newMessage: {
      id: body.data.userMessage.id,
      parts: body.data.userMessage.parts as UIMessage['parts'],
    },
    tools: [],
    reasoning: body.data.custom?.reasoning ?? 'off',
  })

  if (customRequest && prepared) {
    return await startCustomResearch({
      ...customRequest,
      prepared,
      chatId: chat.id,
      userMessageId: body.data.userMessage.id,
    })
  }

  const result = await startResearchJobForChat({
    db,
    event,
    logger,
    userId,
    chat: {
      id: chat.id,
      slug: chat.slug,
      projectId: chat.projectId,
      organizationId: chat.organizationId,
    },
    userMessage: {
      id: body.data.userMessage.id,
      parts: body.data.userMessage.parts as UIMessage['parts'],
    },
    model: body.data.model,
    answers: body.data.answers,
    chatContext,
  })

  logger.set({ jobId: result.job.publicId, jobStatus: result.job.status })

  return result
})
