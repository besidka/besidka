import type { RequestEvent } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const RATE_LIMIT_PREFIX = 'project-sharing-rate-limit'
const RATE_LIMIT = { window: 3600, max: 200 }

export type ProjectSharingAction
  = | 'audience'
    | 'person-add'
    | 'person-role'
    | 'person-remove'
    | 'owner-change'

export interface ProjectSharingRequest {
  db: ReturnType<typeof useDb>
  userId: number
  projectId: string
  personId: string
}

/** The signed-in person and the ids in the path. It gives no right itself. */
export async function openProjectSharing(
  event: RequestEvent,
): Promise<ProjectSharingRequest> {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const { id = '', personId = '' } = getDecodedRouterParams(event)

  return {
    db: useDb(),
    userId: Number(session.user.id),
    projectId: id,
    personId,
  }
}

/**
 * The same before a change. The limit also bounds how many addresses a
 * person can try, because a wrong one gets an answer of its own.
 */
export async function openProjectSharingChange(
  event: RequestEvent,
  action: ProjectSharingAction,
): Promise<ProjectSharingRequest> {
  const request = await openProjectSharing(event)

  await requireLegalConsent(request.userId)
  await enforceKeysRateLimit(
    event,
    String(request.userId),
    RATE_LIMIT_PREFIX,
    RATE_LIMIT,
  )
  useRequestLogger(event).set({
    userId: request.userId,
    projectId: request.projectId,
    attributes: { projectSharing: { action } },
  })

  return request
}
