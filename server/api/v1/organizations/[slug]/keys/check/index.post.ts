import type { KeyCheckResult } from '~~/server/utils/keys/check'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { ORGANIZATION_KEY_PROVIDERS } from '#shared/utils/organization-keys'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { checkProviderKey, isKeyCheckSupported } from '~~/server/utils/keys/check'
import { organizationKeyScope, resolveKey } from '~~/server/utils/keys/resolver'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireOrganizationManager } from '~~/server/utils/organizations/request'

const RATE_LIMIT_RULE = { window: 60, max: 10 }
const RATE_LIMIT_KEY_PREFIX = 'keys-rate-limit:organization:check'

/** Asks the provider whether it accepts the key that is saved now. */
export default defineEventHandler(async (event): Promise<KeyCheckResult> => {
  const { organization, userId } = await requireOrganizationManager(event)
  const body = await readValidatedBody(event, z.object({
    provider: z.enum(ORGANIZATION_KEY_PROVIDERS),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { provider } = body.data

  if (!isKeyCheckSupported(provider)) {
    return { status: 'unknown' }
  }

  await enforceKeysRateLimit(
    event,
    String(userId),
    RATE_LIMIT_KEY_PREFIX,
    RATE_LIMIT_RULE,
  )

  const savedKey = await resolveKey({
    scope: organizationKeyScope(userId, organization.id),
    provider,
  })

  if (!savedKey) {
    throw createError({
      message: 'No saved key for this provider',
      status: 404,
      why: `The organization has no ${provider} key to check.`,
      fix: 'Save the key first.',
    })
  }

  const result = await checkProviderKey(provider, await savedKey.decrypt())

  useRequestLogger(event).set({
    attributes: {
      keyCheck: {
        provider,
        status: result.status,
        organizationId: organization.id,
        ...(result.reason ? { reason: result.reason } : {}),
      },
    },
  })

  return result
})
