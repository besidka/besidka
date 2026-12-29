import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import {
  assertModelAllowed,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { createError } from 'evlog'
import { gatewayIds } from '#shared/utils/gateways'
import { getModelResearch } from '#shared/utils/research'
import {
  findBuiltinCommandInvocation,
  getBuiltinCommand,
} from '#shared/utils/builtin-commands'
import type { UIMessage } from 'ai'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import {
  buildFallbackChatTitle,
  buildSkillTitleSource,
  CHAT_TITLE_DEFAULT,
} from '~~/server/utils/chats/title'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { mayRunWithGoogleData } from '~~/server/utils/google/data-guard'
import { findSkillTitleSource } from '~~/server/utils/skills/runtime/invocation'
import { chatHoldsGoogleData } from '~~/server/utils/tool-approval/google'
import { getControllerModelId, getModel } from '#shared/utils/model'
import {
  defineEventHandler,
  readValidatedBody,
} from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  assertLegalConsent,
  assertModelTransferConsent,
  assertProviderTransferConsent,
  readLegalConsent,
} from '~~/server/utils/legal/consent'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { withSiteKeys } from '~~/server/utils/site/free-access'
import { findModelPayer } from '~~/server/utils/site/free-access-send'

export default defineEventHandler(async (event) => {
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
    gateway: z.enum(gatewayIds).optional(),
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
  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      title: true,
      projectId: true,
      organizationId: true,
      googleDataAt: true,
    },
    with: {
      messages: {
        limit: 1,
        where: {
          role: 'user',
        },
        orderBy: { createdAt: 'asc' },
        columns: {
          parts: true,
        },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  if (chat.title) {
    return chat.title
  }

  const gatewayId = body.data.gateway
  const keyScope = await withSiteKeys(
    event,
    spaceKeyScope(userId, chat.organizationId, 'titles'),
    'chat',
    useRequestLogger(event),
  )

  const policy = await useOrganizationPolicy(event, chat.organizationId)

  assertModelAllowed(policy, await withGatewayPrice(
    policy,
    { gatewayId, modelId: body.data.model },
    keyScope,
  ))

  const initialMessage = chat.messages[0]

  if (!initialMessage) {
    return null
  }

  const initialCommand = findBuiltinCommandInvocation(initialMessage.parts)

  if (initialCommand) {
    const commandTitle = getBuiltinCommand(initialCommand.command).title

    await db.update(schema.chats)
      .set({ title: commandTitle })
      .where(eq(schema.chats.id, chat.id))

    return commandTitle
  }

  let initialText = getFirstTextPart(initialMessage.parts)
  let builtinSkillTitle: string | null = null
  let title = ''

  const runtimeConfig = useRuntimeConfig()
  const legalConsent = await readLegalConsent(userId, db)
  const holdsGoogleData = chatHoldsGoogleData({
    googleDataAt: chat.googleDataAt,
    messages: chat.messages,
  })
  const { model: titleModel, provider: titleProvider } = gatewayId
    ? {}
    : getModel(body.data.model)
  const titleProviderId = titleProvider?.id

  async function isGoogleOff(): Promise<boolean> {
    const payer = await findModelPayer({
      db,
      scope: keyScope,
      gatewayId,
      modelId: body.data!.model,
    })

    return payer?.offOfferTools.has('google') === true
  }

  try {
    assertLegalConsent(legalConsent)

    if (!initialText.trim()) {
      const skill = await findSkillTitleSource({
        event,
        db,
        userId,
        organizationId: chat.organizationId,
        parts: initialMessage.parts,
        logger: useRequestLogger(event),
      })

      if (skill) {
        builtinSkillTitle = skill.builtinTitle
        initialText = buildSkillTitleSource(
          skill.description,
          initialMessage.parts,
          holdsGoogleData,
        )
      }
    }

    if (!initialText.trim()) {
      title = CHAT_TITLE_DEFAULT
    } else if (
      holdsGoogleData
      && (gatewayId || await isGoogleOff() || !await mayRunWithGoogleData({
        holdsGoogleData,
        db,
        scope: keyScope,
        sentModelId: titleModel
          ? getControllerModelId(titleModel)
          : undefined,
        recipient: {
          providerId: titleProviderId,
          modelId: body.data.model,
        },
        gatewaySafeguardsSent: false,
        site: 'chat-title',
        logger: useRequestLogger(event),
      }))
    ) {
      title = builtinSkillTitle ?? buildFallbackChatTitle(initialText)
    } else if (
      runtimeConfig.researchMockEnabled
      && initialText.trim().toLowerCase().startsWith('mock:')
    ) {
      title = buildMockChatTitle(initialText)
    } else if (gatewayId) {
      assertModelTransferConsent(legalConsent, {
        gatewayId,
        modelId: body.data.model,
      })

      const { generateChatTitle } = await useGateway(
        gatewayId,
        keyScope,
        body.data.model,
        [],
        'off',
      )

      title = await generateChatTitle(initialText)
    } else {
      const { provider, model } = useChatProvider(body.data.model)
      const research = getModelResearch(model)
      const titleModelId = research ? research.assistModel : model.id

      assertProviderTransferConsent(legalConsent, provider.id)

      switch (provider.id) {
        case 'openai': {
          const { generateChatTitle } = await useOpenAI(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'google': {
          const { generateChatTitle } = await useGoogle(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'anthropic': {
          const { generateChatTitle } = await useAnthropic(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'xai': {
          const { generateChatTitle } = await useXai(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'deepseek': {
          const { generateChatTitle } = await useDeepSeek(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'moonshotai': {
          const { generateChatTitle } = await useMoonshotAi(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
        case 'qwen': {
          const { generateChatTitle } = await useQwen(
            keyScope,
            titleModelId,
            [],
            'off',
          )

          title = await generateChatTitle(initialText)
          break
        }
      }
    }
  } catch (exception) {
    const chatError = normalizeChatError({ error: exception })

    useRequestLogger(event).set({
      attributes: {
        titleGeneration: {
          fallback: true,
          reason: 'error',
          error: exceptionMessage(exception),
          status: chatError.status,
        },
      },
    })

    title = builtinSkillTitle ?? buildFallbackChatTitle(initialText)
  }

  title = title.trim() || CHAT_TITLE_DEFAULT

  const updatedChat = await db.update(schema.chats)
    .set({
      title,
    })
    .where(eq(schema.chats.id, chat.id))
    .returning({ title: schema.chats.title })
    .get()

  if (!updatedChat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
      why: 'The chat was deleted before its title could be saved.',
    })
  }

  return updatedChat.title
})

function getFirstTextPart(parts: UIMessage['parts'] | null | undefined) {
  const textPart = parts?.find((part) => {
    return part.type === 'text'
  })

  return textPart?.type === 'text' ? textPart.text ?? '' : ''
}

export function buildMockChatTitle(topic: string): string {
  const withoutPrefix = topic.trim()
    .replace(/^mock:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!withoutPrefix) {
    return 'Mock research'
  }

  return withoutPrefix.length > 60
    ? `${withoutPrefix.slice(0, 60).trimEnd()}…`
    : withoutPrefix
}
