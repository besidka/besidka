import type { GoogleByoCapability } from '#shared/utils/google-byo'

export const RECENT_SIGN_IN_REQUIRED = 'recent_sign_in_required'

export const RECENT_SIGN_IN_WINDOW_MINUTES = 10

export const RECENT_SIGN_IN_WINDOW_MS
  = RECENT_SIGN_IN_WINDOW_MINUTES * 60 * 1000

export const RECENT_SIGN_IN_GOOGLE_CAPABILITIES
  = new Set<GoogleByoCapability>([
    'gmail-read',
    'gmail-compose',
    'drive-write',
  ])

/**
 * True when the session started less than ten minutes ago. Better Auth keeps
 * `createdAt` when it refreshes a session, so only a new sign-in, with any
 * method, makes a session recent.
 */
export function isRecentSignIn(
  createdAt: Date | string | null | undefined,
  now: number,
): boolean {
  if (!createdAt) {
    return false
  }

  const signedInAt = new Date(createdAt).getTime()

  return now - signedInAt < RECENT_SIGN_IN_WINDOW_MS
}
