import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH,
  GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH,
  isGoogleOAuthClientId,
  isGoogleOAuthClientSecret,
} from '#shared/utils/google-byo'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { isBesidkaGoogleClientId } from '~~/server/utils/google/client'
import {
  endOrganizationGoogleConnections,
} from '~~/server/utils/google/organization-connections'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  logOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  saveOrganizationGoogleClient,
} from '~~/server/utils/organizations/google-client'
import {
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'

const bodySchema = z.strictObject({
  clientId: z.string().trim().max(GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH),
  clientSecret: z.string().trim().max(GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH),
})

function assertGoogleClient({ clientId, clientSecret }: {
  clientId: string
  clientSecret: string
}): void {
  if (!isGoogleOAuthClientId(clientId)) {
    throw createError({
      message: 'This is not a Google OAuth client ID',
      status: 400,
      why: 'A client ID of a web client ends with '
        + '.apps.googleusercontent.com.',
      fix: 'Copy the client ID from Clients in the Google Auth Platform.',
    })
  }

  if (!isGoogleOAuthClientSecret(clientSecret)) {
    throw createError({
      message: 'This is not a Google OAuth client secret',
      status: 400,
      why: 'A client secret is 20 to 128 visible characters with no spaces.',
      fix: 'Copy the client secret of the same client and paste it again.',
    })
  }

  if (isBesidkaGoogleClientId(clientId)) {
    throw createError({
      message: 'This is Besidka\'s own Google client',
      status: 400,
      why: 'The client must come from a Google Cloud project of your '
        + 'organization.',
      fix: 'Create a web client there and paste its client ID and secret.',
    })
  }
}

/**
 * Saves the Google client of the organization (BES-828), or puts a new one in
 * its place. The connections that members made with the old one end, also when
 * the same pair is saved again. No answer, error or log line ever has the
 * secret.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readConnectorBody(event, bodySchema)

  assertGoogleClient(body)

  const db = useDb()

  await saveOrganizationGoogleClient(db, change, body)
  await endOrganizationGoogleConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, useRequestLogger(event))
  logOrganizationConnectorChange(event, change, 'app-saved', {
    subject: 'google',
    feature: 'google',
  })

  return { success: true }
})
