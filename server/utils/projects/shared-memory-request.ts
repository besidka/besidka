import type { RequestEvent } from 'nuxt/server'
import type { SharedMemoryWriteContext } from '~~/server/utils/projects/shared-memory'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveMemoryJevChecker } from '~~/server/utils/memory/jev-check'
import { enforceMemoryRateLimit } from '~~/server/utils/memory/rate-limit'
import { resolveProjectSpace } from '~~/server/utils/spaces/key-scope'

export interface SharedMemoryRequest {
  db: ReturnType<typeof useDb>
  userId: number
  projectId: string
  entryId: string
}

/** The signed-in person and the ids in the path. It gives no right itself. */
export async function openSharedMemory(
  event: RequestEvent,
): Promise<SharedMemoryRequest> {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const { id = '', entryId = '' } = getDecodedRouterParams(event)

  return {
    db: useDb(),
    userId: Number(session.user.id),
    projectId: id,
    entryId,
  }
}

export async function openSharedMemoryChange(
  event: RequestEvent,
  action: 'add' | 'edit' | 'delete',
): Promise<SharedMemoryRequest> {
  assertNotCrossSiteRequest(event)

  const request = await openSharedMemory(event)

  await requireLegalConsent(request.userId)
  await enforceMemoryRateLimit('write', request.userId, event)
  useRequestLogger(event).set({
    userId: request.userId,
    projectId: request.projectId,
    attributes: { sharedMemory: { action } },
  })

  return request
}

/** The checks of the text run on the key of the organization. */
export async function createSharedMemoryWriteContext(
  event: RequestEvent,
  request: SharedMemoryRequest,
): Promise<SharedMemoryWriteContext> {
  const { db, userId, projectId } = request
  const logger = useRequestLogger(event)
  const spaceId = await resolveProjectSpace(db, userId, projectId, null)

  return {
    db,
    userId,
    logger,
    jev: await resolveMemoryJevChecker({
      db,
      scope: spaceKeyScope(userId, spaceId, 'memory'),
      logger,
    }),
  }
}
