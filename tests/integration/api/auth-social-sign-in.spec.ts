import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { isRecentSignIn } from '#shared/utils/recent-sign-in'
import * as schema from '~~/server/db/schema'
import {
  GITHUB_AUTHORIZE_URL,
  GITHUB_CLIENT_ID,
  GOOGLE_AUTHORIZE_URL,
  GOOGLE_CLIENT_ID,
  PRODUCTION_ORIGIN,
  createAuthHarness,
  mergeCookies,
} from '../../setup/helpers/auth-harness'
import type {
  AuthHarness,
  ProviderIdentity,
  SocialProviderId,
} from '../../setup/helpers/auth-harness'

const mocks = vi.hoisted(() => ({
  signInMethodConnected: vi.fn(),
  loggerSet: vi.fn(),
}))

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: mocks.loggerSet }),
}))

vi.mock('~~/server/utils/account/security-emails', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/account/security-emails')
  >()
  const stubbed = Object.fromEntries(Object.keys(original).map((name) => {
    return [name, vi.fn(async () => {})]
  }))

  return {
    ...stubbed,
    sendSignInMethodConnectedEmail: mocks.signInMethodConnected,
  }
})

vi.mock('~~/server/utils/analytics/activation', () => ({
  recordSignupActivation: vi.fn(async () => {}),
  resolveSignupUtm: vi.fn(async () => null),
}))

const CALLBACK_PATH = '/chats/new'
const ERROR_CALLBACK_PATH = '/signin'

const AUTHORIZE_URLS: Record<SocialProviderId, string> = {
  google: GOOGLE_AUTHORIZE_URL,
  github: GITHUB_AUTHORIZE_URL,
}

const CLIENT_IDS: Record<SocialProviderId, string> = {
  google: GOOGLE_CLIENT_ID,
  github: GITHUB_CLIENT_ID,
}

function redirectUrl(response: Response): URL {
  return new URL(response.headers.get('location') ?? '', PRODUCTION_ORIGIN)
}

function redirectTarget(response: Response): string {
  const url = redirectUrl(response)

  return `${url.pathname}${url.search}`
}

interface StartedSignIn {
  authorizationUrl: URL
  cookie: string
}

function identityFor(
  provider: SocialProviderId,
  email: string,
): ProviderIdentity {
  return {
    subject: provider === 'google' ? '109876543210987654321' : '4242424',
    email,
    name: 'Social Tester',
    emailVerified: true,
  }
}

describe.each<SocialProviderId>(['google', 'github'])(
  'social sign-in through the real Better Auth handler (%s)',
  (provider) => {
    let harness: AuthHarness
    let previousCi: string | undefined

    beforeEach(async () => {
      vi.resetModules()
      previousCi = process.env.CI
      process.env.CI = ''
      harness = await createAuthHarness()
    })

    afterEach(() => {
      harness.close()
      process.env.CI = previousCi
      vi.unstubAllGlobals()
    })

    async function startSignIn(): Promise<StartedSignIn> {
      const response = await harness.request('/api/auth/sign-in/social', {
        body: {
          provider,
          callbackURL: CALLBACK_PATH,
          errorCallbackURL: ERROR_CALLBACK_PATH,
        },
      })

      expect(response.status).toBe(200)

      const payload = await response.json() as {
        url: string
        redirect: boolean
      }

      expect(payload.redirect).toBe(true)

      return {
        authorizationUrl: new URL(payload.url),
        cookie: mergeCookies('', response),
      }
    }

    async function completeCallback(
      started: StartedSignIn,
      identity: ProviderIdentity,
      overrides: { code?: string, state?: string } = {},
    ): Promise<Response> {
      const params = started.authorizationUrl.searchParams
      const code = overrides.code ?? harness.issueCode({
        provider,
        codeChallenge: params.get('code_challenge') ?? '',
        redirectUri: `${PRODUCTION_ORIGIN}/api/auth/callback/${provider}`,
        identity,
      })
      const query = new URLSearchParams({
        code,
        state: overrides.state ?? params.get('state') ?? '',
      })

      return harness.request(
        `/api/auth/callback/${provider}?${query.toString()}`,
        { cookie: started.cookie },
      )
    }

    function loggedCallbackOutcomes(): unknown[] {
      return mocks.loggerSet.mock.calls
        .map(([fields]) => fields?.attributes?.authCallback)
        .filter(Boolean)
    }

    async function sessionEmail(cookie: string): Promise<string | null> {
      const response = await harness.request('/api/auth/get-session', {
        cookie,
      })
      const payload = await response.json() as {
        user?: { email: string }
      } | null

      return payload?.user?.email ?? null
    }

    it('starts with a provider URL carrying the registered redirect URI, '
      + 'state and an S256 PKCE challenge', async () => {
      const { authorizationUrl } = await startSignIn()
      const params = authorizationUrl.searchParams

      expect(`${authorizationUrl.origin}${authorizationUrl.pathname}`)
        .toBe(AUTHORIZE_URLS[provider])
      expect(params.get('client_id')).toBe(CLIENT_IDS[provider])
      expect(params.get('response_type')).toBe('code')
      expect(params.get('redirect_uri'))
        .toBe(`${PRODUCTION_ORIGIN}/api/auth/callback/${provider}`)
      expect(params.get('state')).toMatch(/^[\w-]{16,}$/)
      expect(params.get('code_challenge_method')).toBe('S256')
      expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/)
      expect(harness.unexpectedRequests).toEqual([])
    })

    it('exchanges the code, creates the user, the account row and a '
      + 'session', async () => {
      const email = `new-${provider}-user@example.com`
      const started = await startSignIn()
      const callback = await completeCallback(
        started,
        identityFor(provider, email),
      )

      expect(harness.calls.filter(call => call.rejectedReason)).toEqual([])
      expect(harness.unexpectedRequests).toEqual([])
      expect(callback.status).toBe(302)
      expect(redirectTarget(callback)).toBe(CALLBACK_PATH)

      const cookie = mergeCookies(started.cookie, callback)

      expect(await sessionEmail(cookie)).toBe(email)

      const users = await harness.testDb.db.select()
        .from(schema.users)
        .where(eq(schema.users.email, email))

      expect(users).toHaveLength(1)

      const accounts = await harness.testDb.db.select()
        .from(schema.accounts)
        .where(eq(schema.accounts.userId, users[0]!.id))

      expect(accounts.map(account => account.providerId)).toEqual([provider])
      expect(accounts[0]!.accountId)
        .toBe(identityFor(provider, email).subject)

      const sessions = await harness.testDb.db.select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, users[0]!.id))

      expect(sessions).toHaveLength(1)
      expect(isRecentSignIn(sessions[0]!.createdAt, Date.now())).toBe(true)
      expect(loggedCallbackOutcomes()).toEqual([
        expect.objectContaining({ provider, outcome: 'success' }),
      ])
      expect(JSON.stringify(mocks.loggerSet.mock.calls)).not.toContain(email)
    })

    it('links the provider to an existing email and password user with the '
      + 'same email', async () => {
      const email = `existing-${provider}-user@example.com`
      const signUp = await harness.request('/api/auth/sign-up/email', {
        body: {
          name: 'Existing User',
          email,
          password: 'Password123!',
        },
      })

      expect(signUp.status).toBe(200)

      await harness.testDb.db.update(schema.users)
        .set({ emailVerified: true })
        .where(eq(schema.users.email, email))

      const started = await startSignIn()
      const callback = await completeCallback(
        started,
        identityFor(provider, email),
      )

      expect(callback.status).toBe(302)
      expect(redirectTarget(callback)).toBe(CALLBACK_PATH)

      const users = await harness.testDb.db.select()
        .from(schema.users)
        .where(eq(schema.users.email, email))

      expect(users).toHaveLength(1)

      const accounts = await harness.testDb.db.select()
        .from(schema.accounts)
        .where(eq(schema.accounts.userId, users[0]!.id))

      expect(accounts.map(account => account.providerId).sort())
        .toEqual(['credential', provider].sort())
      expect(mocks.signInMethodConnected).toHaveBeenCalledWith(
        expect.objectContaining({ providerId: provider }),
      )
      expect(await sessionEmail(mergeCookies(started.cookie, callback)))
        .toBe(email)
    })

    it('does not link the provider to an email and password user who has '
      + 'not verified the email', async () => {
      const email = `unverified-${provider}-user@example.com`

      await harness.request('/api/auth/sign-up/email', {
        body: {
          name: 'Unverified User',
          email,
          password: 'Password123!',
        },
      })

      const started = await startSignIn()
      const callback = await completeCallback(
        started,
        identityFor(provider, email),
      )

      expect(redirectUrl(callback).searchParams.get('error'))
        .toBe('account_not_linked')

      const accounts = await harness.testDb.db.select()
        .from(schema.accounts)
        .where(eq(schema.accounts.providerId, provider))

      expect(accounts).toEqual([])
    })

    it('sends the user to the error page with invalid_code when the '
      + 'provider rejects the code exchange', async () => {
      const started = await startSignIn()
      const callback = await completeCallback(
        started,
        identityFor(provider, `rejected-${provider}@example.com`),
        { code: 'code-the-provider-never-issued' },
      )

      expect(callback.status).toBe(302)

      const location = redirectUrl(callback)

      expect(location.searchParams.get('error')).toBe('invalid_code')
      expect(loggedCallbackOutcomes()).toEqual([
        expect.objectContaining({
          provider,
          outcome: 'error',
          errorCode: 'invalid_code',
        }),
      ])
    })

    it('refuses a callback whose state does not match the started '
      + 'sign-in', async () => {
      const started = await startSignIn()
      const callback = await completeCallback(
        started,
        identityFor(provider, `state-${provider}@example.com`),
        { state: 'forged-state-value-0000000000' },
      )

      expect(callback.status).toBe(302)

      const location = redirectUrl(callback)

      expect(location.searchParams.get('error')).toBeTruthy()
      expect(harness.calls.some((call) => {
        return call.method === 'POST'
      })).toBe(false)
    })
  },
)
