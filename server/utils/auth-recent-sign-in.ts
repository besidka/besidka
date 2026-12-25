import { createError } from 'evlog'
import { and, eq, gt } from 'drizzle-orm'
import {
  RECENT_SIGN_IN_REQUIRED,
  RECENT_SIGN_IN_WINDOW_MINUTES,
  isRecentSignIn,
} from '#shared/utils/recent-sign-in'
import * as schema from '~~/server/db/schema'

/**
 * Refuses a step that a stolen session must not take, unless the user signed
 * in during the last few minutes. Reads the D1 row, never the cached session,
 * so a session that was ended is refused at once.
 */
export async function assertRecentSignIn(): Promise<void> {
  const session = await useUserSession()
  const token = session?.session.token
  const [stored] = token
    ? await useDb()
      .select({ createdAt: schema.sessions.createdAt })
      .from(schema.sessions)
      .where(and(
        eq(schema.sessions.token, token),
        gt(schema.sessions.expiresAt, new Date()),
      ))
      .limit(1)
    : []

  if (isRecentSignIn(stored?.createdAt, Date.now())) {
    return
  }

  throw createError({
    message: 'Sign in again to continue',
    status: 403,
    code: RECENT_SIGN_IN_REQUIRED,
    why: 'This step needs a sign-in from the last '
      + `${RECENT_SIGN_IN_WINDOW_MINUTES} minutes`,
    fix: 'Sign out, sign in again and repeat the step',
  })
}
