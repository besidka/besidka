import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  ARTIFACT_CONSENT_VERSION,
  artifactConsentPurposes,
} from '#shared/utils/artifact-consent'
import {
  recordArtifactConsent,
  toLegalConsentState,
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
    version: z.string().min(1).max(32),
    artifactConsent: z.literal(true),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'The consent box must be ticked',
      status: 400,
      why: body.error.message,
      fix: 'Tick the box to give your consent, or cancel.',
    })
  }

  if (body.data.version !== ARTIFACT_CONSENT_VERSION) {
    throw createError({
      message: 'The consent text has changed',
      status: 409,
      why: `You agreed to version ${body.data.version}, the current version is ${ARTIFACT_CONSENT_VERSION}.`,
      fix: 'Reload the page and read the updated text before you agree.',
    })
  }

  const userId = parseInt(session.user.id)
  const record = await recordArtifactConsent(userId, body.data.purpose)

  logger.set({
    userId,
    attributes: {
      legalConsent: {
        action: 'artifact-granted',
        purpose: body.data.purpose,
        version: ARTIFACT_CONSENT_VERSION,
      },
    },
  })

  return toLegalConsentState(record)
})
