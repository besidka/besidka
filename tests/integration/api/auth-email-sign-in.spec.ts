import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRecentSignIn } from '#shared/utils/recent-sign-in'
import * as schema from '~~/server/db/schema'
import { hashAuthStorageKey } from '~~/server/utils/auth-secondary-storage'
import { AUTH_SMOKE_HEADER } from '~~/server/utils/auth-smoke-bypass'
import {
  TURNSTILE_SITEVERIFY_URL,
  createAuthHarness,
  insertAuthUser,
  mergeCookies,
} from '../../setup/helpers/auth-harness'
import type { AuthHarness } from '../../setup/helpers/auth-harness'

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
}))

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/account/security-emails', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/account/security-emails')
  >()

  return Object.fromEntries(Object.keys(original).map((name) => {
    return [name, vi.fn(async () => {})]
  }))
})

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordSignupActivation: vi.fn(async () => {}),
  resolveSignupUtm: vi.fn(async () => null),
}))

const PASSWORD = 'Password123!'
const SMOKE_EMAIL = 'smoke-account@example.test'
const SMOKE_TOKEN = 'test-smoke-token-0123456789abcdef0123456789'

describe('email and password sign-in through the real Better Auth handler',
  () => {
    let harness: AuthHarness
    let previousCi: string | undefined

    beforeEach(async () => {
      vi.resetModules()
      previousCi = process.env.CI
      process.env.CI = ''
      harness = await createAuthHarness({
        turnstile: true,
        smokeSecrets: { email: SMOKE_EMAIL, token: SMOKE_TOKEN },
      })
    })

    afterEach(() => {
      harness.close()
      process.env.CI = previousCi
      vi.unstubAllGlobals()
    })

    async function createUser(
      email: string,
      emailVerified: boolean,
    ): Promise<void> {
      const { useServerAuth } = await import('~~/server/utils/auth')
      const context = await useServerAuth().$context
      const user = await insertAuthUser(harness.testDb.db, {
        name: 'Email User',
        email,
        emailVerified,
      })

      await context.internalAdapter.linkAccount({
        userId: user.id,
        providerId: 'credential',
        accountId: user.id,
        password: await context.password.hash(PASSWORD),
      })
    }

    function createVerifiedUser(email: string): Promise<void> {
      return createUser(email, true)
    }

    function signIn(
      email: string,
      password: string,
      headers: Record<string, string> = {},
    ): Promise<Response> {
      return harness.request('/api/auth/sign-in/email', {
        body: { email, password },
        headers,
      })
    }

    function turnstileCalls(): number {
      return harness.calls.filter((call) => {
        return call.url === TURNSTILE_SITEVERIFY_URL
      }).length
    }

    it('signs the smoke account in past Turnstile and creates a session',
      async () => {
        await createVerifiedUser(SMOKE_EMAIL)

        const response = await signIn(SMOKE_EMAIL, PASSWORD, {
          [AUTH_SMOKE_HEADER]: SMOKE_TOKEN,
        })

        expect(response.status).toBe(200)
        expect(turnstileCalls()).toBe(0)

        const session = await harness.request('/api/auth/get-session', {
          cookie: mergeCookies('', response),
        })
        const payload = await session.json() as { user: { email: string } }

        expect(payload.user.email).toBe(SMOKE_EMAIL)
        expect(mocks.loggerSet).toHaveBeenCalledWith({
          attributes: { authSmoke: { smokeBypass: true } },
        })
      })

    it('still checks the smoke account password', async () => {
      await createVerifiedUser(SMOKE_EMAIL)

      const response = await signIn(SMOKE_EMAIL, 'wrong-password', {
        [AUTH_SMOKE_HEADER]: SMOKE_TOKEN,
      })

      expect(response.status).toBe(401)
    })

    it('still requires a verified email for the smoke account', async () => {
      await createUser(SMOKE_EMAIL, false)

      const response = await signIn(SMOKE_EMAIL, PASSWORD, {
        [AUTH_SMOKE_HEADER]: SMOKE_TOKEN,
      })
      const payload = await response.json() as { code?: string }

      expect(response.status).toBe(403)
      expect(payload.code).toBe('EMAIL_NOT_VERIFIED')
    })

    it('keeps Turnstile for any other account, even with the smoke token',
      async () => {
        const email = 'regular-user@example.test'

        await createVerifiedUser(email)

        const withToken = await signIn(email, PASSWORD, {
          [AUTH_SMOKE_HEADER]: SMOKE_TOKEN,
        })
        const withRefusedCaptcha = await signIn(email, PASSWORD, {
          'x-captcha-response': 'refused-by-turnstile',
        })

        expect(withToken.status).toBe(400)
        expect(withRefusedCaptcha.status).toBe(403)
        expect(turnstileCalls()).toBe(1)
        expect(mocks.loggerSet).toHaveBeenCalledWith({
          attributes: { authSmoke: { smokeBypass: false } },
        })
      })

    it('emails a reset link to the page, and its token works once',
      async () => {
        const email = 'forgetful-user@example.test'
        const newPassword = 'NewPassword123!'

        harness.close()
        vi.resetModules()
        harness = await createAuthHarness()

        await createVerifiedUser(email)

        const requested = await harness.request(
          '/api/auth/request-password-reset',
          { body: { email, redirectTo: '/new-password' } },
        )

        expect(requested.status).toBe(200)

        const sent = vi.mocked(sendTemplateEmail).mock.calls.at(-1)![0]
        const link = new URL((sent.props as { url: string }).url)
        const token = link.searchParams.get('token')

        expect(link.pathname).toBe('/new-password')
        expect(token).toBeTruthy()

        const reset = () => harness.request('/api/auth/reset-password', {
          body: { newPassword, token },
        })

        expect([...harness.kv.values.keys()].join('\n')).not.toContain(token)
        expect((await reset()).status).toBe(200)

        const repeated = await reset()
        const payload = await repeated.json() as { code?: string }

        expect(repeated.status).toBe(400)
        expect(payload.code).toBe('INVALID_TOKEN')
      })

    describe('session keys in KV', () => {
      const email = 'returning-user@example.test'

      async function signInWithTokenCookie() {
        await createVerifiedUser(email)

        const cookie = mergeCookies('', await signIn(email, PASSWORD))
          .split('; ')
          .find(part => part.includes('session_token='))!
        const token = decodeURIComponent(cookie.split('=')[1]!).split('.')[0]!
        const hashedKey = await hashAuthStorageKey('auth', token)

        return { cookie, token, hashedKey }
      }

      async function sessionEmail(cookie: string) {
        const response = await harness.request('/api/auth/get-session', {
          cookie,
        })
        const payload = await response.json() as {
          user: { email: string }
        } | null

        return payload?.user.email ?? null
      }

      beforeEach(async () => {
        harness.close()
        vi.resetModules()
        harness = await createAuthHarness()
      })

      it('never holds the session token in a key name', async () => {
        const { cookie, token, hashedKey } = await signInWithTokenCookie()
        const names = [...harness.kv.values.keys()]

        expect(names).toContain(hashedKey)
        expect(names.join('\n')).not.toContain(token)
        expect(await sessionEmail(cookie)).toBe(email)
      })

      it('gives a new sign-in time to every sign-in and keeps it when the '
        + 'session is extended', async () => {
        const { cookie } = await signInWithTokenCookie()
        const { db } = harness.testDb
        const [signedIn] = await db.select().from(schema.sessions)

        expect(isRecentSignIn(signedIn!.createdAt, Date.now())).toBe(true)

        const oldSignIn = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
        const soon = new Date(Date.now() + 60 * 60 * 1000)

        await db.update(schema.sessions)
          .set({ createdAt: oldSignIn, expiresAt: soon })
        harness.kv.values.clear()

        expect(await sessionEmail(cookie)).toBe(email)

        const [extended] = await db.select().from(schema.sessions)

        expect(extended!.expiresAt.getTime()).toBeGreaterThan(soon.getTime())
        expect(isRecentSignIn(extended!.createdAt, Date.now())).toBe(false)
      })

      it('accepts a session stored under its plain key until sign-out',
        async () => {
          const { cookie, token, hashedKey } = await signInWithTokenCookie()
          const plainKey = `auth:${token}`

          harness.kv.values.set(plainKey, harness.kv.values.get(hashedKey)!)
          harness.kv.values.delete(hashedKey)

          expect(await sessionEmail(cookie)).toBe(email)

          const signedOut = await harness.request('/api/auth/sign-out', {
            body: {},
            cookie,
          })

          expect(signedOut.status).toBe(200)
          expect(harness.kv.values.has(plainKey)).toBe(false)
          expect(await sessionEmail(cookie)).toBeNull()
        })
    })

    it('never logs the smoke email or token', async () => {
      await createVerifiedUser(SMOKE_EMAIL)
      await signIn(SMOKE_EMAIL, PASSWORD, { [AUTH_SMOKE_HEADER]: SMOKE_TOKEN })

      const logged = JSON.stringify(mocks.loggerSet.mock.calls)

      expect(logged).not.toContain(SMOKE_EMAIL)
      expect(logged).not.toContain(SMOKE_TOKEN)
    })
  })
