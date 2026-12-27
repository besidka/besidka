import {
  assertFeatureGroupAllowed,
  assertModelAllowed,
  useOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import type { LanguageModel } from 'ai'
import { MAX_USER_MESSAGE_TEXT_LENGTH } from '#shared/utils/chat-message-limits'
import { gatewayIds } from '#shared/utils/gateways'
import { getModelResearch } from '#shared/utils/research'
import { createError } from 'evlog'
import { mapResearchProviderError } from '~~/server/utils/chats/errors'
import { useChatProvider } from '~~/server/utils/chats/provider'
import { buildResearchAssistModelInstance } from '~~/server/utils/research/assist-model'
import {
  loadSendableResearchChatContext,
} from '~~/server/utils/research/chat-context'
import {
  generateResearchClarifications,
} from '~~/server/utils/research/clarify'
import {
  clarifyCustomResearch,
} from '~~/server/utils/research/custom/clarify'
import {
  MOCK_RESEARCH_CLARIFICATIONS,
} from '~~/server/utils/research/mock-clarifications'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { resolveChatOrRequestSpace } from '~~/server/utils/spaces/request'
import { readKeyOwnerType } from '~~/server/utils/keys/owner-copy'

const MAX_HOSTED_TOPIC_LENGTH = 2000

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const body = await readValidatedBody(event, z.object({
    model: z.string().nonempty(),
    topic: z.string().min(1).max(MAX_USER_MESSAGE_TEXT_LENGTH),
    chatSlug: z.ulid().optional(),
    custom: z.object({
      gateway: z.enum(gatewayIds).optional(),
    }).optional(),
  }).refine(({ custom, topic }) => {
    return custom !== undefined || topic.length <= MAX_HOSTED_TOPIC_LENGTH
  }, { message: 'The topic is too long.' }).safeParse)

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

  const userId = parseInt(session.user.id)

  await requireLegalConsent(userId)

  const spaceId = await resolveChatOrRequestSpace(
    event,
    userId,
    body.data.chatSlug,
  )
  const policy = await useOrganizationPolicy(event, spaceId)

  assertFeatureGroupAllowed(policy, 'research')

  const scope = spaceKeyScope(userId, spaceId, 'research')

  if (body.data.custom) {
    return await clarifyCustomResearch({
      event,
      logger,
      scope,
      modelId: body.data.model,
      gatewayId: body.data.custom.gateway ?? null,
      topic: body.data.topic,
      chatSlug: body.data.chatSlug,
    })
  }

  const { provider, model } = useChatProvider(body.data.model)

  assertModelAllowed(policy, { modelId: model.id })

  const research = getModelResearch(model)
  const supportedProviderId = provider.id === 'openai' || provider.id === 'google'
    ? provider.id
    : undefined

  if (!research || !supportedProviderId) {
    throw createError({
      message: 'This model does not support deep research.',
      status: 400,
      why: 'The selected model has no deep research capability.',
      fix: 'Select one of the dedicated deep research models.',
    })
  }

  logger.set({
    userId,
    operation: 'research-clarify',
    attributes: {
      research: {
        providerId: provider.id,
        model: body.data.model,
      },
    },
  })

  const runtimeConfig = useRuntimeConfig()
  const useMock = runtimeConfig.researchMockEnabled
    && body.data.topic.trim().toLowerCase().startsWith('mock:')

  if (useMock) {
    logger.set({
      questionsCount: MOCK_RESEARCH_CLARIFICATIONS.questions.length,
    })

    return MOCK_RESEARCH_CLARIFICATIONS
  }

  const chatContext = await loadSendableResearchChatContext({
    db: useDb(),
    userId,
    chatSlug: body.data.chatSlug,
    topic: body.data.topic,
  })

  try {
    const instance: LanguageModel = await buildResearchAssistModelInstance(
      scope,
      supportedProviderId,
      research.assistModel,
    )
    const clarifications = await generateResearchClarifications({
      instance,
      topic: body.data.topic,
      chatContext,
    })

    logger.set({ questionsCount: clarifications.questions.length })

    return clarifications
  } catch (exception) {
    const chatError = mapResearchProviderError({
      error: exception,
      providerId: supportedProviderId,
      keyOwner: await readKeyOwnerType(scope, supportedProviderId),
      event,
      code: 'clarification-failed',
      message: 'Could not prepare research questions.',
    })

    logger.set({
      stage: 'generate-clarifications',
      providerStatus: chatError.status,
      providerRequestId: chatError.providerRequestId,
      attributes: {
        research: {
          errorCode: chatError.code,
        },
      },
    })

    throw createError({ ...chatError })
  }
})
