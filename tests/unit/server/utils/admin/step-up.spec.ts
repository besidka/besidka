import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS,
  ADMIN_STEP_UP_REQUIRED,
} from '#shared/utils/admin-step-up'
import * as schema from '~~/server/db/schema'
import {
  assertAdminStepUp,
  claimStepUpAttempt,
  hasRecentStepUp,
  recordStepUp,
} from '~~/server/utils/admin/step-up'
import {
  createMemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const NOW = new Date('2026-12-25T10:00:00.000Z')
const TOKEN = 'session-token'

function minutesFromNow(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * 60 * 1000)
}

describe('admin step-up', () => {
  let testDb: MemoryExtractionTestDb
  let session: { token: string } | null

  async function seedSession(
    values: Partial<typeof schema.sessions.$inferInsert> = {},
    twoFactorEnabled = true,
  ): Promise<void> {
    const token = values.token ?? TOKEN
    const [user] = await testDb.db.insert(schema.users).values({
      name: token,
      email: `${token}@example.test`,
      emailVerified: true,
      twoFactorEnabled,
    }).returning({ id: schema.users.id })

    await testDb.db.insert(schema.sessions).values({
      userId: user!.id,
      token,
      expiresAt: minutesFromNow(60),
      ...values,
    })
  }

  async function readSession(token = TOKEN) {
    const [row] = await testDb.db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.token, token))

    return row
  }

  function contextWith(requireAdminTwoFactor: boolean) {
    return { config: { requireAdminTwoFactor } } as never
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    testDb = createMemoryExtractionTestDb()
    session = { token: TOKEN }
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useUserSession', async () => {
      return session ? { session } : null
    })
  })

  afterEach(() => {
    testDb.close()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([
    ['never confirmed', { steppedUpAt: null }, false],
    ['confirmed 9 minutes ago', { steppedUpAt: minutesFromNow(-9) }, true],
    ['confirmed 10 minutes ago', { steppedUpAt: minutesFromNow(-10) }, false],
    ['expired', {
      steppedUpAt: minutesFromNow(-1),
      expiresAt: minutesFromNow(-1),
    }, false],
  ])('treats a session that was %s as fresh: %o', async (
    _label,
    values,
    expected,
  ) => {
    await seedSession(values)

    expect(await hasRecentStepUp(testDb.db, TOKEN)).toBe(expected)
  })

  it('keeps the confirmation to the session that typed the code',
    async () => {
      await seedSession()
      await seedSession({ token: 'other-session' })
      await recordStepUp(testDb.db, TOKEN)

      expect(await hasRecentStepUp(testDb.db, TOKEN)).toBe(true)
      expect(await hasRecentStepUp(testDb.db, 'other-session')).toBe(false)
    })

  it('refuses a session that was ended', async () => {
    await seedSession({ steppedUpAt: NOW })
    await testDb.db.delete(schema.sessions)

    expect(await hasRecentStepUp(testDb.db, TOKEN)).toBe(false)
  })

  it('gives a session a fixed number of guesses, also in parallel',
    async () => {
      await seedSession()

      const claims = await Promise.all(
        Array.from({ length: ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS + 3 }, () => {
          return claimStepUpAttempt(testDb.db, TOKEN)
        }),
      )

      expect(claims.filter(claim => claim === 'claimed'))
        .toHaveLength(ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS)
      expect(claims.filter(claim => claim === 'exhausted')).toHaveLength(3)
      expect((await readSession())?.stepUpAttempts)
        .toBe(ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS)
    })

  it('starts the count again after a right code', async () => {
    await seedSession({ stepUpAttempts: 4 })
    await recordStepUp(testDb.db, TOKEN)

    expect((await readSession())?.stepUpAttempts).toBe(0)
    expect((await readSession())?.steppedUpAt).toEqual(NOW)
  })

  it.each([
    ['an account that is still setting two-factor up', TOKEN, false],
    ['an unknown session', 'missing-token', true],
  ])('does not count guesses for %s', async (_label, token, twoFactor) => {
    await seedSession({}, twoFactor)

    expect(await claimStepUpAttempt(testDb.db, token)).toBe('not_applicable')
    expect((await readSession())?.stepUpAttempts).toBeNull()
  })

  it('lets a confirmed session through and refuses the others', async () => {
    await seedSession({ steppedUpAt: minutesFromNow(-1) })
    await expect(assertAdminStepUp(contextWith(true))).resolves.toBeUndefined()

    vi.setSystemTime(minutesFromNow(10))
    await expect(assertAdminStepUp(contextWith(true))).rejects.toMatchObject({
      status: 403,
      code: ADMIN_STEP_UP_REQUIRED,
    })

    session = null
    await expect(assertAdminStepUp(contextWith(true))).rejects.toMatchObject({
      status: 403,
    })
  })

  it('asks for nothing where admins need no two-factor authentication',
    async () => {
      await expect(assertAdminStepUp(contextWith(false)))
        .resolves.toBeUndefined()
    })
})
