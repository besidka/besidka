import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH,
  GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH,
  isGoogleOAuthClientId,
  isGoogleOAuthClientSecret,
} from '#shared/utils/google-byo'
import { assertRecentSignIn } from '~~/server/utils/auth-recent-sign-in'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { requireGoogleByoAccess } from '~~/server/utils/google/byo-access'
import {
  hasStoredGoogleByoClient,
  isGoogleByoClientChange,
  resolveGoogleByoAcknowledgedAt,
  saveGoogleByoClient,
} from '~~/server/utils/google/byo-client'
import { isBesidkaGoogleClientId } from '~~/server/utils/google/client'
import { changeGoogleByoClient } from '~~/server/utils/google/connection'
import { readGoogleConnection } from '~~/server/utils/google/store'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const bodySchema = z.object({
  clientId: z.string().trim().max(GOOGLE_OAUTH_CLIENT_ID_MAX_LENGTH),
  clientSecret: z.string().trim().max(GOOGLE_OAUTH_CLIENT_SECRET_MAX_LENGTH),
  acknowledged: z.boolean().optional(),
})

function acknowledgementRequired() {
  return createError({
    message: 'Confirm that the Google Cloud project is yours',
    status: 400,
    why: 'Saving your own client needs your confirmation that the project '
      + 'is yours, that only you (and at most a few people you know) use it, '
      + 'and that you accepted Google\'s API Terms of Service and API '
      + 'Services User Data Policy for it',
    fix: 'Tick the confirmation on the form and save again',
  })
}

function invalidClientId() {
  return createError({
    message: 'This is not a Google OAuth client id',
    status: 400,
    why: 'A client id of a Web OAuth client ends with '
      + '.apps.googleusercontent.com',
    fix: 'Copy the client id from Clients in the Google Auth Platform',
  })
}

function invalidClientSecret() {
  return createError({
    message: 'This is not a Google OAuth client secret',
    status: 400,
    why: 'A client secret is 20 to 128 visible characters with no spaces',
    fix: 'Copy the client secret of the same client and paste it again',
  })
}

function besidkaClientRefused() {
  return createError({
    message: 'This is Besidka\'s own Google client',
    status: 400,
    why: 'Your own client must come from a Google Cloud project of yours, '
      + 'not from the client Besidka uses for sign-in or Google Drive',
    fix: 'Create a Web client in your own Google Cloud project and paste its '
      + 'client id and secret',
  })
}

/**
 * Saves or replaces the user's own Google OAuth client (`google.byo`
 * gate only) as one encrypted `keys` row of the
 * `google-oauth-client` kind. Needs a sign-in from the last ten minutes
 * (`assertRecentSignIn`, BES-509). Besidka's own sign-in or Drive client is
 * refused. The secret is write-only: the answer only says it was saved.
 * Saving a different client id or a different secret first ends the
 * connection made with the old client (revoke, tokens cleared, Always allow
 * grants back to Needs approval), also one that a connect at the same moment
 * saved late (BES-494); so does saving a client while no client
 * is stored but an own-client connection row is left; saving the same pair
 * again keeps the connection and the original acknowledgement time. The
 * body must carry `acknowledged: true` (the user's confirmation that the
 * Google Cloud project is theirs and that they accepted Google's API terms);
 * the time of the confirmation is stored in the same encrypted value, and a
 * new pair gets a new time. Neither value is logged or echoed in an error.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleByoAccess(event, {
    write: true,
    rateLimit: 'write',
  })

  await assertRecentSignIn()

  const body = await readConnectorBody(event, bodySchema)

  if (body.acknowledged !== true) {
    throw acknowledgementRequired()
  }

  if (!isGoogleOAuthClientId(body.clientId)) {
    throw invalidClientId()
  }

  if (!isGoogleOAuthClientSecret(body.clientSecret)) {
    throw invalidClientSecret()
  }

  if (isBesidkaGoogleClientId(body.clientId)) {
    throw besidkaClientRefused()
  }

  const db = useDb()
  const logger = useRequestLogger(event)
  const credentials = {
    clientId: body.clientId,
    clientSecret: body.clientSecret,
  }
  const acknowledgedAt = await resolveGoogleByoAcknowledgedAt(
    db,
    userId,
    credentials,
    new Date().toISOString(),
  )
  const isChange = await isGoogleByoClientChange(db, userId, credentials)
  const hasConnectionWithoutClient = !isChange
    && !await hasStoredGoogleByoClient(db, userId)
    && !!await readGoogleConnection(db, userId, 'byo')
  const save = async () => {
    await saveGoogleByoClient(db, userId, credentials, acknowledgedAt)
  }
  let connectionEnded = false

  if (isChange || hasConnectionWithoutClient) {
    const change = await changeGoogleByoClient({ db, userId, logger }, save)

    connectionEnded = change.connectionEnded
  } else {
    await save()
  }

  logger.set({
    attributes: {
      google: {
        byoClient: 'saved',
        clientReplaced: isChange,
        connectionEnded,
      },
    },
  })

  event.res.headers.set('cache-control', 'no-store')

  return { saved: true, connectionEnded }
})
