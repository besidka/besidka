import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { recordKeyCheckFailedActivation } from '~~/server/utils/analytics/activation'
import { checkProviderKey, isKeyCheckSupported } from '~~/server/utils/keys/check'
import type { KeyCheckResult } from '~~/server/utils/keys/check'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { personalKeyScope, resolveKey } from '~~/server/utils/keys/resolver'

const RATE_LIMIT_RULE = { window: 60, max: 10 }
const RATE_LIMIT_KEY_PREFIX = 'keys-rate-limit:check:post'

export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, z.object({
    provider: z.string().trim().min(1).max(64),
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

  const provider = body.data.provider
  const logger = useRequestLogger(event)

  if (!isKeyCheckSupported(provider)) {
    return { status: 'unknown' } satisfies KeyCheckResult
  }

  await enforceKeysRateLimit(
    event,
    session.user.id,
    RATE_LIMIT_KEY_PREFIX,
    RATE_LIMIT_RULE,
  )

  const userId = parseInt(session.user.id)
  const savedKey = await resolveKey({
    scope: personalKeyScope(userId),
    provider,
  })

  if (!savedKey) {
    throw createError({
      message: 'No saved key for this provider',
      status: 404,
      why: `There is no ${provider} key to check.`,
      fix: 'Save the key first.',
    })
  }

  const result = await checkProviderKey(
    provider,
    await savedKey.decrypt(),
  )

  logger.set({
    attributes: {
      keyCheck: {
        provider,
        status: result.status,
        ...(result.reason && { reason: result.reason }),
      },
    },
  })

  if (result.status === 'rejected') {
    await recordKeyCheckFailedActivation(
      userId,
      provider,
      result.reason ?? 'rejected',
      logger,
    )
  }

  return result
})
