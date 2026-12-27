import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'
import { RUN_CODE_REQUEST_PERMISSION_WRITES_PER_MINUTE } from '#shared/utils/run-code-request'
import { createAuthRateLimitStorage } from '~~/server/utils/auth-rate-limit'
import { assertConnectorWriteRequest } from '~~/server/utils/connectors/route'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const RATE_LIMIT_KEY_PREFIX = 'run-code-permission-rate-limit'
const RATE_LIMIT_WINDOW_SECONDS = 60
const RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS = 60

function tooManyRequests(event: RequestEvent, retryAfterSeconds: number) {
  event.res.headers.set('Retry-After', String(retryAfterSeconds))

  return createError({
    message: 'Too many permission changes',
    status: 429,
    why: `At most ${RUN_CODE_REQUEST_PERMISSION_WRITES_PER_MINUTE} `
      + 'Run code permission changes are allowed per minute',
    fix: 'Wait a moment before retrying',
  })
}

async function enforceWriteRateLimit(
  event: RequestEvent,
  userId: number,
): Promise<void> {
  let result: { allowed: boolean, retryAfter: number | null }

  try {
    const storage = createAuthRateLimitStorage(useKV(), RATE_LIMIT_KEY_PREFIX)

    result = await storage.consume(String(userId), {
      window: RATE_LIMIT_WINDOW_SECONDS,
      max: RUN_CODE_REQUEST_PERMISSION_WRITES_PER_MINUTE,
    })
  } catch {
    useRequestLogger(event).set({
      attributes: { runCodeRequest: { rateLimit: 'unavailable' } },
    })

    throw tooManyRequests(event, RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS)
  }

  if (!result.allowed) {
    throw tooManyRequests(
      event,
      result.retryAfter ?? RATE_LIMIT_UNAVAILABLE_RETRY_SECONDS,
    )
  }
}

/**
 * The gate of the Run code request permission routes, in this order: the
 * same-origin write guard (writes only), a session, the `code-execution`
 * and `tool-approvals` flags with their Labs toggles on (a 404 otherwise),
 * then the write limit, which fails closed when KV cannot count. Returns
 * the session user id: the routes only ever touch that user's row.
 */
export async function requireRunCodePermissionAccess(
  event: RequestEvent,
  options: { write: boolean },
): Promise<number> {
  if (options.write) {
    assertConnectorWriteRequest(event)
  }

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  await requireFeature(event, 'code-execution', null)
  await requireFeature(event, 'tool-approvals', null)

  const userId = parseInt(session.user.id)

  if (options.write) {
    await enforceWriteRateLimit(event, userId)
  }

  useRequestLogger(event).set({ userId })

  return userId
}
