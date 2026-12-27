import type {
  CustomResearchEstimateResponse,
} from '#shared/types/research-custom.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { MAX_USER_MESSAGE_TEXT_LENGTH } from '#shared/utils/chat-message-limits'
import { getSuggestedResearchCostCapUsd } from '#shared/utils/research-custom'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  loadResearchChatContext,
} from '~~/server/utils/research/chat-context'
import { buildResearchBrief } from '~~/server/utils/research/custom/brief'
import {
  customResearchChoiceSchema,
  researchAnswersSchema,
} from '~~/server/utils/research/custom/request-schema'
import {
  resolveCustomResearchSetup,
} from '~~/server/utils/research/custom/setup'
import {
  isResearchMockTopic,
  requireCustomResearch,
} from '~~/server/utils/research/custom/start'
import { normalizeResearchAnswers } from '~~/server/utils/research/job-claim'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { resolveChatOrRequestSpace } from '~~/server/utils/spaces/request'

const bodySchema = customResearchChoiceSchema.extend({
  model: z.string().nonempty(),
  topic: z.string().min(1).max(MAX_USER_MESSAGE_TEXT_LENGTH),
  answers: researchAnswersSchema.optional(),
  chatSlug: z.ulid().optional(),
})

/** What the start card of a custom run shows. It spends nothing. */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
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

  const userId = parseInt(session.user.id)

  await requireLegalConsent(userId)

  const spaceId = await resolveChatOrRequestSpace(
    event,
    userId,
    body.data.chatSlug,
  )

  await requireCustomResearch(event, body.data.preset, spaceId)

  logger.set({
    userId,
    operation: 'research-estimate',
    attributes: {
      research: {
        model: body.data.model,
        gateway: body.data.gateway ?? null,
        preset: body.data.preset,
      },
    },
  })

  const db = useDb()
  const setup = await resolveCustomResearchSetup({
    db,
    scope: spaceKeyScope(userId, spaceId, 'research'),
    modelId: body.data.model,
    options: body.data,
    brief: buildResearchBrief(
      body.data.topic,
      normalizeResearchAnswers(body.data.answers),
    ),
    chatContext: await loadResearchChatContext({
      db,
      userId,
      chatSlug: body.data.chatSlug,
      topic: body.data.topic,
    }),
    isMock: isResearchMockTopic(body.data.topic),
    logger,
  })
  const { budget } = setup
  const response: CustomResearchEstimateResponse = {
    preset: budget.preset,
    searchProvider: setup.searchProvider,
    availableSearchProviders: setup.availableSearchProviders,
    caps: budget.caps,
    estimate: budget.estimate,
    suggestedCostCapUsd: getSuggestedResearchCostCapUsd(budget.estimate),
    minCostCapUsd: setup.minCostCapUsd,
  }

  return response
})
