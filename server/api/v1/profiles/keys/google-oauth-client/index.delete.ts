import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { removeGoogleByoClient } from '~~/server/utils/google/connection'
import { requireGoogleAccess } from '~~/server/utils/google/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * Deletes the stored own Google OAuth client. Removal only, so it needs the
 * session and the same-origin guard but not
 * `google.byo`, like Disconnect: a user who lost the flag can always remove
 * the secret they left behind. The client goes first and then the connection
 * made with it ends, exactly like Disconnect: the grant is revoked at Google
 * (best effort; revoking needs no client secret), the tokens are cleared,
 * Always allow grants go back to Needs approval and the access-ended cleanup
 * runs, even when no connection row exists. If the connection cannot
 * even be read, the request fails and nothing is deleted. If ending the
 * connection or the last Always allow clear fails, the request fails too,
 * after the client is already deleted; a retry finishes the rest and answers
 * 404 when only the clear was left.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireGoogleAccess(event, {
    write: true,
    rateLimit: 'write',
    feature: false,
  })
  const db = useDb()
  const logger = useRequestLogger(event)
  const removal = await removeGoogleByoClient({ db, userId, logger })

  logger.set({
    attributes: {
      google: {
        byoClient: removal.deleted ? 'deleted' : 'missing',
        connectionEnded: removal.connectionEnded,
      },
    },
  })

  event.res.headers.set('cache-control', 'no-store')

  if (!removal.deleted && !removal.connectionEnded) {
    throw createError({
      message: 'No Google OAuth client is saved',
      status: 404,
      why: 'There is no client of your own to delete',
      fix: 'Reload the page',
    })
  }

  return {
    deleted: removal.deleted,
    connectionEnded: removal.connectionEnded,
    revoked: removal.revoked,
  }
})
