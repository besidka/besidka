import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import { limitSiteKeyRequests } from '~~/server/utils/admin/site-keys'
import { throwAdminError } from '~~/server/utils/features/admin'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { checkProviderKey, isKeyCheckSupported } from '~~/server/utils/keys/check'
import { readSiteKeyForAdmin } from '~~/server/utils/keys/resolver'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * Asks the provider whether it accepts the key that is saved now. The page does
 * it right after a save, so the authenticator code is still fresh.
 */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)

  await createFeatureAdminWriteContext(event, adminContext)
  await limitSiteKeyRequests(event, adminContext, 'check')

  const body = await readValidatedBody(event, z.strictObject({
    provider: z.enum(SITE_KEY_PROVIDERS),
  }).safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const { provider } = body.data

  if (!isKeyCheckSupported(provider)) {
    return { status: 'unknown' }
  }

  const apiKey = await readSiteKeyForAdmin({ provider })

  if (apiKey === null) {
    throwAdminError(
      404,
      'No saved key for this provider',
      `The site has no ${provider} key to check.`,
      'Save the key first.',
    )
  }

  const result = await checkProviderKey(provider, apiKey)

  useRequestLogger(event).set({
    attributes: {
      siteKeyCheck: {
        provider,
        status: result.status,
        ...(result.reason ? { reason: result.reason } : {}),
      },
    },
  })

  return result
})
