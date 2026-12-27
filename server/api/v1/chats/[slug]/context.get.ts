import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { loadOwnedChatContext } from '~~/server/utils/chats/context/load-chat-context'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { resolveChatOrRequestSpace } from '~~/server/utils/spaces/request'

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

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const logger = useRequestLogger(event)
  const userId = parseInt(session.user.id)
  const spaceId = await resolveChatOrRequestSpace(
    event,
    userId,
    params.data.slug,
  )
  const artifactsFeature = await evaluateFeatureForEvent(
    event,
    'artifacts',
    spaceId,
    { recordExposure: false },
  )
  const connectorsFeature = await evaluateFeatureForEvent(
    event,
    'connectors',
    spaceId,
    { recordExposure: false },
  )
  const context = await loadOwnedChatContext(
    useDb(),
    userId,
    params.data.slug,
    {
      includeArtifacts: artifactsFeature.active,
      includeConnectors: connectorsFeature.active,
    },
  )

  if (!context) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  logger.set({
    chatContext: {
      outputs: context.counts.outputs,
      inputs: context.counts.inputs,
      used: context.counts.used,
    },
  })

  return context
})
