import type { RequestEvent } from 'nuxt/server'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const CHANGE_LIMIT = { window: 3600, max: 200 }
const COPY_LIMIT = { window: 3600, max: 30 }

export type SpaceShareAction
  = | 'settings'
    | 'update'
    | 'person-remove'
    | 'stop'
    | 'copy'

export interface SpaceShareRequest {
  db: ReturnType<typeof useDb>
  userId: number
  /** Of the chat for its author, of the share for a reader. */
  slug: string
  params: Record<string, string>
}

/** The signed-in person and the ids in the path. It gives no right itself. */
export async function openSpaceShareRequest(
  event: RequestEvent,
): Promise<SpaceShareRequest> {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const params = getDecodedRouterParams(event)

  return {
    db: useDb(),
    userId: Number(session.user.id),
    slug: params.slug ?? '',
    params,
  }
}

/**
 * The same before a change. The limit also bounds how many addresses a
 * person can try, because a wrong one gets an answer of its own.
 */
export async function openSpaceShareChange(
  event: RequestEvent,
  action: SpaceShareAction,
): Promise<SpaceShareRequest> {
  assertNotCrossSiteRequest(event)

  const request = await openSpaceShareRequest(event)

  await requireLegalConsent(request.userId)
  await enforceKeysRateLimit(
    event,
    String(request.userId),
    action === 'copy' ? 'space-share-copy' : 'space-share',
    action === 'copy' ? COPY_LIMIT : CHANGE_LIMIT,
  )
  useRequestLogger(event).set({
    userId: request.userId,
    attributes: { spaceShare: { action, slug: request.slug } },
  })

  return request
}
