import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { createAuthRateLimitStorage } from '~~/server/utils/auth-rate-limit'
import { PROFILE_AVATAR_RATE_LIMITS } from '#shared/utils/profile-avatar'

const PROFILE_AVATAR_RATE_LIMIT_KEY_PREFIX = 'profile-avatar-rate-limit'

/**
 * One per-user limiter for every profile photo change (upload, crop and
 * delete): 5 a minute and 20 an hour, the usual short burst plus a longer
 * window. A crop is part of the upload request, so it never counts twice.
 * Counted in KV; a KV failure refuses the change instead of letting an
 * uncounted one through.
 */
export async function enforceProfileAvatarRateLimit(
  userId: number,
  event?: Pick<RequestEvent, 'res'>,
): Promise<void> {
  const kv = useKV()

  for (const rule of PROFILE_AVATAR_RATE_LIMITS) {
    const storage = createAuthRateLimitStorage(
      kv,
      `${PROFILE_AVATAR_RATE_LIMIT_KEY_PREFIX}:${rule.window}`,
      { denyOnKvError: true },
    )
    const result = await storage.consume(String(userId), {
      window: rule.window,
      max: rule.max,
    })

    if (result.allowed) {
      continue
    }

    if (event && result.retryAfter !== null) {
      event.res.headers.set('Retry-After', String(result.retryAfter))
    }

    const isShortWindow = rule.window <= 60

    throw createError({
      message: isShortWindow
        ? 'Too many photo changes. Try again in a minute.'
        : 'Too many photo changes. Try again in an hour.',
      status: 429,
      why: `Profile photo changes are limited to ${rule.max} `
        + (isShortWindow ? 'a minute' : 'an hour'),
      fix: 'Wait a little, then try again',
    })
  }
}
