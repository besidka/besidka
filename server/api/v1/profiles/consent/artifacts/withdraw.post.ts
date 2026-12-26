import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { artifactConsentPurposes } from '#shared/utils/artifact-consent'
import {
  toLegalConsentState,
  withdrawArtifactConsent,
} from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { enforceMemoryRateLimit } from '~~/server/utils/memory/rate-limit'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await enforceMemoryRateLimit(
    'legal-consent',
    parseInt(session.user.id),
    event,
  )

  const body = await readValidatedBody(event, z.object({
    purpose: z.enum(artifactConsentPurposes),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const userId = parseInt(session.user.id)
  const record = await withdrawArtifactConsent(userId, body.data.purpose)

  logger.set({
    userId,
    attributes: {
      legalConsent: {
        action: 'artifact-withdrawn',
        purpose: body.data.purpose,
      },
    },
  })

  return toLegalConsentState(record)
})
