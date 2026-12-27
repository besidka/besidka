import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_STEP_UP_ATTEMPTS_EXHAUSTED,
  ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS,
  ADMIN_STEP_UP_REQUIRED,
} from '#shared/utils/admin-step-up'
import * as schema from '~~/server/db/schema'
import { generateTotp, readTotpSecret } from '../../e2e/helpers/totp'
import {
  PRODUCTION_ORIGIN,
  createAuthHarness,
  insertAuthUser,
  mergeCookies,
  pkceChallengeOf,
} from '../../setup/helpers/auth-harness'
import type { AuthHarness } from '../../setup/helpers/auth-harness'

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: vi.fn() }),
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
const EMAIL = 'admin@example.test'
const REDIRECT_URI = 'https://client.example/callback'
const ADMIN_SCOPE = 'chats:read admin:features'

describe('authenticator codes inside a session through Better Auth', () => {
  let harness: AuthHarness
  let previousCi: string | undefined
  let secret: string

  async function createAdmin(): Promise<void> {
    const { useServerAuth } = await import('~~/server/utils/auth')
    const context = await useServerAuth().$context
    const user = await insertAuthUser(harness.testDb.db, {
      name: 'Admin',
      email: EMAIL,
      emailVerified: true,
    })

    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: user.id,
      password: await context.password.hash(PASSWORD),
    })
    await harness.testDb.db.insert(schema.userRoles).values({
      userId: Number(user.id),
      role: 'admin',
    })
  }

  function signInWithPassword(): Promise<Response> {
    return harness.request('/api/auth/sign-in/email', {
      body: { email: EMAIL, password: PASSWORD },
    })
  }

  function verifyCode(code: string, cookie: string): Promise<Response> {
    return harness.request('/api/auth/two-factor/verify-totp', {
      body: { code },
      cookie,
    })
  }

  function wrongCode(): string {
    const right = generateTotp(secret)

    return right.slice(0, 5) + String((Number(right[5]) + 5) % 10)
  }

  async function enableTwoFactor(): Promise<string> {
    const cookie = mergeCookies('', await signInWithPassword())
    const enabled = await harness.request('/api/auth/two-factor/enable', {
      body: { password: PASSWORD },
      cookie,
    })
    const payload = await enabled.json() as { totpURI: string }

    secret = readTotpSecret(payload.totpURI)

    const verified = await verifyCode(generateTotp(secret), cookie)

    expect(verified.status).toBe(200)

    return mergeCookies(cookie, verified)
  }

  async function signInWithCode(): Promise<string> {
    const challenge = mergeCookies('', await signInWithPassword())
    const verified = await verifyCode(generateTotp(secret), challenge)

    expect(verified.status).toBe(200)

    return mergeCookies(challenge, verified)
  }

  async function readNewestSession() {
    const rows = await harness.testDb.db.select().from(schema.sessions)

    return rows.at(-1)!
  }

  async function forgetStepUp(): Promise<void> {
    await harness.testDb.db.update(schema.sessions).set({ steppedUpAt: null })
  }

  async function registerClient(): Promise<string> {
    const response = await harness.request('/api/auth/oauth2/register', {
      body: {
        client_name: 'Test connector',
        redirect_uris: [REDIRECT_URI],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
    })
    const payload = await response.json() as { client_id: string }

    return payload.client_id
  }

  async function authorize(
    clientId: string,
    cookie: string,
    extra: Record<string, string> = {},
  ): Promise<URL> {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      scope: ADMIN_SCOPE,
      state: 'state',
      code_challenge: pkceChallengeOf('verifier'.repeat(8)),
      code_challenge_method: 'S256',
      ...extra,
    })
    const response = await harness.request(
      `/api/auth/oauth2/authorize?${query}`,
      { cookie },
    )

    return new URL(response.headers.get('location')!, PRODUCTION_ORIGIN)
  }

  function consent(
    page: URL,
    cookie: string,
    scope: string,
  ): Promise<Response> {
    return harness.request('/api/auth/oauth2/consent', {
      body: {
        accept: true,
        scope,
        oauth_query: page.search.slice(1),
      },
      cookie,
    })
  }

  beforeEach(async () => {
    vi.resetModules()
    previousCi = process.env.CI
    process.env.CI = ''
    harness = await createAuthHarness()
    await createAdmin()
  })

  afterEach(() => {
    harness.close()
    process.env.CI = previousCi
    vi.unstubAllGlobals()
  })

  it('records the code typed at setup and at sign-in', async () => {
    await enableTwoFactor()
    expect((await readNewestSession()).steppedUpAt).toBeInstanceOf(Date)

    await signInWithCode()
    expect((await readNewestSession()).steppedUpAt).toBeInstanceOf(Date)
    expect((await readNewestSession()).stepUpAttempts).toBe(0)
  })

  it('records a right code typed later and keeps the session', async () => {
    await enableTwoFactor()

    const cookie = await signInWithCode()

    await forgetStepUp()

    const { id } = await readNewestSession()
    const response = await verifyCode(generateTotp(secret), cookie)

    expect(response.status).toBe(200)
    expect(await readNewestSession()).toMatchObject({
      id,
      steppedUpAt: expect.any(Date),
      stepUpAttempts: 0,
    })
  })

  it('never sends the step-up columns to the browser', async () => {
    const cookie = await enableTwoFactor()
    const response = await harness.request('/api/auth/get-session', { cookie })
    const text = await response.text()

    expect(text).toContain(EMAIL)
    expect(text).not.toMatch(/step/i)
  })

  it('stops a session after too many wrong codes, even with a right one',
    async () => {
      await enableTwoFactor()

      const cookie = await signInWithCode()

      await forgetStepUp()

      for (
        let attempt = 0;
        attempt < ADMIN_STEP_UP_MAX_FAILED_ATTEMPTS;
        attempt += 1
      ) {
        harness.kv.values.clear()
        expect((await verifyCode(wrongCode(), cookie)).status).toBe(401)
      }

      harness.kv.values.clear()

      const refused = await verifyCode(generateTotp(secret), cookie)

      expect(refused.status).toBe(429)
      expect(await refused.json()).toMatchObject({
        code: ADMIN_STEP_UP_ATTEMPTS_EXHAUSTED,
      })
      expect((await readNewestSession()).steppedUpAt).toBeNull()

      harness.kv.values.clear()
      await signInWithCode()
      expect((await readNewestSession()).steppedUpAt).toBeInstanceOf(Date)
    })

  it('gives feature access to an app only after a fresh code', async () => {
    await enableTwoFactor()

    const cookie = await signInWithCode()
    const clientId = await registerClient()

    await forgetStepUp()

    const page = await authorize(clientId, cookie)

    expect(page.pathname).toBe('/oauth/consent')

    const refused = await consent(page, cookie, ADMIN_SCOPE)

    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: ADMIN_STEP_UP_REQUIRED })
    expect(await harness.testDb.db.select().from(schema.oauthConsents))
      .toEqual([])

    expect((await verifyCode(generateTotp(secret), cookie)).status).toBe(200)
    expect((await consent(page, cookie, ADMIN_SCOPE)).status).toBe(200)

    await forgetStepUp()

    const repeated = await authorize(clientId, cookie)

    expect(repeated.pathname).toBe('/oauth/consent')
    expect((await consent(repeated, cookie, ADMIN_SCOPE)).status).toBe(403)
    expect((await consent(repeated, cookie, 'chats:read')).status).toBe(200)
  })

  it('skips the page for a repeated request after a fresh code', async () => {
    await enableTwoFactor()

    const cookie = await signInWithCode()
    const clientId = await registerClient()
    const page = await authorize(clientId, cookie)

    expect((await consent(page, cookie, ADMIN_SCOPE)).status).toBe(200)

    const repeated = await authorize(clientId, cookie)

    expect(repeated.origin + repeated.pathname).toBe(REDIRECT_URI)
    expect(repeated.searchParams.get('code')).toBeTruthy()
  })

  it('drops feature access from a request that may not show a page',
    async () => {
      await enableTwoFactor()

      const cookie = await signInWithCode()
      const clientId = await registerClient()
      const page = await authorize(clientId, cookie)

      expect((await consent(page, cookie, ADMIN_SCOPE)).status).toBe(200)
      await forgetStepUp()

      const earlierKeys = new Set(harness.kv.values.keys())
      const silent = await authorize(clientId, cookie, { prompt: 'none' })
      const issuedCode = [...harness.kv.values.entries()]
        .find(([key, value]) => {
          return !earlierKeys.has(key) && value.includes('authorization_code')
        })?.[1]

      expect(silent.origin + silent.pathname).toBe(REDIRECT_URI)
      expect(silent.searchParams.get('code')).toBeTruthy()
      expect(issuedCode).toContain('chats:read')
      expect(issuedCode).not.toContain('admin:features')
    })
})
