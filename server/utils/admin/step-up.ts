import type { FeatureRequestContext } from '~~/server/utils/features/context'
import { createError } from 'evlog'
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm'
import {
  ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS,
  ADMIN_STEP_UP_REQUIRED,
  ADMIN_STEP_UP_WINDOW_MINUTES,
} from '#shared/utils/admin-step-up'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

type StepUpClaim = 'claimed' | 'exhausted' | 'not_applicable'

const WINDOW_IN_MS = ADMIN_STEP_UP_WINDOW_MINUTES * 60 * 1000

/**
 * Counts one authenticator code typed inside a signed-in session before it is
 * checked. The count lives on the session row and grows in one statement, so
 * parallel requests cannot get more guesses than the limit. A session that
 * has used them up can never confirm again; signing in creates a new one.
 *
 * Applies only to an account that already has two-factor authentication on:
 * without a session the call belongs to a sign-in, and without two-factor
 * authentication it finishes the setup. Both have their own limits.
 */
export async function claimStepUpAttempt(
  db: DbClient,
  sessionToken: string,
): Promise<StepUpClaim> {
  const [session] = await db
    .select({ twoFactorEnabled: schema.users.twoFactorEnabled })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(
      eq(schema.sessions.token, sessionToken),
      gt(schema.sessions.expiresAt, new Date()),
    ))
    .limit(1)

  if (session?.twoFactorEnabled !== true) {
    return 'not_applicable'
  }

  const claimed = await db
    .update(schema.sessions)
    .set({
      stepUpAttempts: sql`coalesce(${schema.sessions.stepUpAttempts}, 0) + 1`,
    })
    .where(and(
      eq(schema.sessions.token, sessionToken),
      or(
        isNull(schema.sessions.stepUpAttempts),
        lt(schema.sessions.stepUpAttempts, ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS),
      ),
    ))
    .returning({ id: schema.sessions.id })

  return claimed.length > 0 ? 'claimed' : 'exhausted'
}

export async function recordStepUp(
  db: DbClient,
  sessionToken: string,
): Promise<void> {
  await db
    .update(schema.sessions)
    .set({ steppedUpAt: new Date(), stepUpAttempts: 0 })
    .where(eq(schema.sessions.token, sessionToken))
}

/**
 * True when this session confirmed an authenticator code within the window.
 * Reads the D1 row, never the cached session, so a session that was ended is
 * refused at once.
 */
export async function hasRecentStepUp(
  db: DbClient,
  sessionToken: string,
): Promise<boolean> {
  const now = Date.now()
  const [session] = await db
    .select({ id: schema.sessions.id })
    .from(schema.sessions)
    .where(and(
      eq(schema.sessions.token, sessionToken),
      gt(schema.sessions.expiresAt, new Date(now)),
      gt(schema.sessions.steppedUpAt, new Date(now - WINDOW_IN_MS)),
    ))
    .limit(1)

  return Boolean(session)
}

/**
 * Refuses an admin write unless the session confirmed an authenticator code
 * in the last few minutes. Skipped where admins need no two-factor
 * authentication (dev and CI), because such an account has no codes.
 */
export async function assertAdminStepUp(
  adminContext: FeatureRequestContext,
): Promise<void> {
  if (!adminContext.config.requireAdminTwoFactor) {
    return
  }

  const session = await useUserSession()
  const sessionToken = session?.session.token

  if (sessionToken && await hasRecentStepUp(useDb(), sessionToken)) {
    return
  }

  throw createError({
    message: 'Confirm it\'s you with a code from your authenticator app',
    status: 403,
    code: ADMIN_STEP_UP_REQUIRED,
    why: 'Admin changes need a code typed in the last '
      + `${ADMIN_STEP_UP_WINDOW_MINUTES} minutes`,
  })
}
