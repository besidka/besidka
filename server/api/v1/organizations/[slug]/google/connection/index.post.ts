import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { resolveSafeNextPath } from '#shared/utils/auth-redirect'
import { GOOGLE_CONNECT_DEFAULT_RETURN_PATH } from '#shared/utils/google-connections'
import {
  getOrganizationGoogleCapabilities,
  getOrganizationGoogleScopes,
  toOrganizationGoogleMode,
} from '#shared/utils/organization-google'
import { RECENT_SIGN_IN_GOOGLE_CAPABILITIES } from '#shared/utils/recent-sign-in'
import { assertRecentSignIn } from '~~/server/utils/auth-recent-sign-in'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { startGoogleConnection } from '~~/server/utils/google/connection'
import { requireGoogleAccess } from '~~/server/utils/google/route'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  assertCanConnectOrganizationGoogle,
} from '~~/server/utils/organizations/google-access'
import { requireOrganizationMember } from '~~/server/utils/organizations/request'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

const RETURN_TO_MAX_LENGTH = 200

const bodySchema = z.strictObject({
  returnTo: z.string().max(RETURN_TO_MAX_LENGTH).optional(),
})

/**
 * Starts connecting a member's own Google account through the client of the
 * organization and returns Google's consent URL. It asks for what the tools
 * that are on need, and nothing else. Mail and changes of files need a
 * sign-in from the last ten minutes, as with the own client.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleAccess(event, {
    write: true,
    rateLimit: 'write',
    feature: false,
  })
  const { organization } = await requireOrganizationMember(event)
  const body = await readConnectorBody(event, bodySchema)

  await requireLegalConsent(userId)

  const db = useDb()
  const logger = useRequestLogger(event)
  const { settings } = await assertCanConnectOrganizationGoogle({
    db,
    userId,
    organizationId: organization.id,
    logger,
  })
  const needsRecentSignIn = getOrganizationGoogleCapabilities(settings)
    .some(capability => RECENT_SIGN_IN_GOOGLE_CAPABILITIES.has(capability))

  if (needsRecentSignIn) {
    await assertRecentSignIn()
  }

  return await startGoogleConnection({
    db,
    kv: useKV(),
    userId,
    clientMode: toOrganizationGoogleMode(organization.id),
    origin: resolveRequestPublicOrigin(event),
    returnTo: resolveSafeNextPath(body.returnTo)
      ?? GOOGLE_CONNECT_DEFAULT_RETURN_PATH,
    capabilityScopes: getOrganizationGoogleScopes(settings),
    logger,
  })
})
