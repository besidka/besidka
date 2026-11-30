import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { consumeMemoryRateLimit } from '~~/server/utils/auth-rate-limit'

export type OfficeOutputRateLimitKind = 'files' | 'text'

const OFFICE_OUTPUT_RATE_LIMITS: Record<
  OfficeOutputRateLimitKind,
  { window: number, max: number }
> = {
  files: { window: 60, max: 60 },
  text: { window: 60, max: 30 },
}

/**
 * Per-user limit on the two read routes behind the output file cards. It
 * counts in isolate memory like the other read routes, so a page load never
 * costs a KV write (KV allows one write per second per key). `files` is one
 * request per 20 cards, `text` one per opened preview.
 */
export function enforceOfficeOutputRateLimit(
  event: RequestEvent,
  userId: number,
  kind: OfficeOutputRateLimitKind,
): void {
  const result = consumeMemoryRateLimit(
    `office-output-${kind}:${userId}`,
    OFFICE_OUTPUT_RATE_LIMITS[kind],
  )

  if (result.allowed) {
    return
  }

  if (result.retryAfter !== null) {
    event.res.headers.set('Retry-After', String(result.retryAfter))
  }

  throw createError({
    message: 'Too many requests',
    status: 429,
    why: 'Too many file card requests in a short time',
    fix: 'Wait a moment before retrying',
  })
}
