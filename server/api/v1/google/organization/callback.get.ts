import type { RequestEvent } from 'nuxt/server'
import { defineEventHandler, sendRedirect } from 'nuxt/server'
import { GOOGLE_CONNECT_DEFAULT_RETURN_PATH } from '#shared/utils/google-connections'
import { GOOGLE_ORGANIZATION_RESULT_QUERY_KEY } from '#shared/utils/organization-google'
import { handleGoogleOAuthCallback } from '~~/server/utils/google/callback'
import { requireGoogleAccess } from '~~/server/utils/google/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const FOUND = 302

async function passGate(event: RequestEvent): Promise<number | null> {
  try {
    return await requireGoogleAccess(event, {
      write: false,
      rateLimit: 'callback',
      feature: false,
      navigation: true,
    })
  } catch (exception) {
    const status = (exception as { status?: unknown }).status

    useRequestLogger(event).set({
      attributes: {
        google: {
          step: 'callback',
          clientMode: 'organization',
          outcome: 'error',
          reason: status === 429 ? 'rate-limited' : 'gate-refused',
          gateStatus: typeof status === 'number' ? status : null,
        },
      },
    })

    return null
  }
}

/**
 * Google's redirect target for the clients of all organizations. The state
 * says which organization it is for, and the right to use its client is
 * checked before the code is exchanged and again after the connection is
 * saved. See `handleGoogleOAuthCallback`.
 */
export default defineEventHandler(async (event) => {
  const userId = await passGate(event)

  if (userId === null) {
    event.res.headers.set('cache-control', 'no-store')
    event.res.headers.set('referrer-policy', 'no-referrer')

    const url = new URL(GOOGLE_CONNECT_DEFAULT_RETURN_PATH, 'http://localhost')

    url.searchParams.set(GOOGLE_ORGANIZATION_RESULT_QUERY_KEY, 'error')

    return sendRedirect(event, `${url.pathname}${url.search}`, FOUND)
  }

  return await handleGoogleOAuthCallback(event, {
    userId,
    clientMode: 'organization',
  })
})
