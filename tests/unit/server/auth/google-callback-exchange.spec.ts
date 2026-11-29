import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { oAuthProxy } from 'better-auth/plugins'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getAllowedHosts,
  withPlatformScheme,
} from '../../../../server/utils/auth-hosts'

const TEST_SECRET = 'test-secret-with-more-than-32-characters-0000'
const PRODUCTION_BASE_URL = 'https://besidka.com'
const WORKER_REPORTED_ORIGIN = 'http://besidka.com'
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
const GOOGLE_USER_EMAIL = 'google-user@example.com'

type MemoryDatabase = Record<string, Record<string, unknown>[]>

interface FlowOptions {
  correctScheme: boolean
  existingCredentialUser?: { emailVerified: boolean }
}

interface FlowResult {
  authorizeRedirectUri: string | null
  tokenRedirectUri: string | null
  callbackLocation: string | null
  sessionCookieSet: boolean
  database: MemoryDatabase
}

function encodeSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function createGoogleIdToken(): string {
  const issuedAt = Math.floor(Date.now() / 1000)

  return [
    encodeSegment({ alg: 'RS256', typ: 'JWT' }),
    encodeSegment({
      iss: 'https://accounts.google.com',
      aud: GOOGLE_CLIENT_ID,
      sub: 'google-subject-1',
      email: GOOGLE_USER_EMAIL,
      email_verified: true,
      name: 'Google User',
      iat: issuedAt,
      exp: issuedAt + 3600,
    }),
    'signature',
  ].join('.')
}

function createAuth(database: MemoryDatabase) {
  return betterAuth({
    secret: TEST_SECRET,
    database: memoryAdapter(database),
    baseURL: {
      allowedHosts: getAllowedHosts(PRODUCTION_BASE_URL),
      protocol: 'auto',
      fallback: PRODUCTION_BASE_URL,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
    },
    socialProviders: {
      google: {
        clientId: GOOGLE_CLIENT_ID,
        clientSecret: 'test-client-secret',
        includeGrantedScopes: false,
      },
    },
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ['google', 'github', 'email-password'],
        allowDifferentEmails: false,
      },
    },
    plugins: [oAuthProxy({ productionURL: PRODUCTION_BASE_URL })],
    logger: { disabled: true },
  })
}

function toWorkerRequest(
  path: string,
  init: RequestInit,
  correctScheme: boolean,
): Request {
  const request = new Request(`${WORKER_REPORTED_ORIGIN}${path}`, init)

  if (!correctScheme) {
    return request
  }

  return withPlatformScheme(request, new URL(`${PRODUCTION_BASE_URL}${path}`))
}

/**
 * Stands in for Google's token endpoint with its one rule that matters here:
 * the code exchange must repeat the `redirect_uri` of the authorize request.
 */
function stubGoogleTokenEndpoint(
  authorizeRedirectUri: string | null,
  onRedirectUri: (redirectUri: string | null) => void,
) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)

    if (request.url !== GOOGLE_TOKEN_ENDPOINT) {
      throw new Error(`Unexpected fetch to ${request.url}`)
    }

    const redirectUri = new URLSearchParams(await request.text())
      .get('redirect_uri')

    onRedirectUri(redirectUri)

    if (redirectUri !== authorizeRedirectUri) {
      return Response.json(
        { error: 'redirect_uri_mismatch', error_description: 'Bad Request' },
        { status: 400 },
      )
    }

    return Response.json({
      access_token: 'test-access-token',
      expires_in: 3599,
      scope: 'openid email profile',
      token_type: 'Bearer',
      id_token: createGoogleIdToken(),
    })
  })
}

async function seedCredentialUser(
  auth: ReturnType<typeof createAuth>,
  emailVerified: boolean,
) {
  const context = await auth.$context
  const user = await context.internalAdapter.createUser({
    name: 'Email User',
    email: GOOGLE_USER_EMAIL,
    emailVerified,
  })

  await context.internalAdapter.linkAccount({
    userId: user.id,
    providerId: 'credential',
    accountId: user.id,
    password: 'hashed-password',
  })
}

async function runGoogleSignIn(options: FlowOptions): Promise<FlowResult> {
  const database: MemoryDatabase = {
    user: [],
    session: [],
    account: [],
    verification: [],
  }
  const auth = createAuth(database)

  if (options.existingCredentialUser) {
    await seedCredentialUser(
      auth,
      options.existingCredentialUser.emailVerified,
    )
  }

  const signInResponse = await auth.handler(toWorkerRequest(
    '/api/auth/sign-in/social',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'origin': PRODUCTION_BASE_URL,
      },
      body: JSON.stringify({ provider: 'google', callbackURL: '/chats/new' }),
    },
    options.correctScheme,
  ))
  const { url } = await signInResponse.json() as { url: string }
  const authorizeUrl = new URL(url)
  const authorizeRedirectUri = authorizeUrl.searchParams.get('redirect_uri')
  const cookies = signInResponse.headers.getSetCookie()
    .map((cookie) => {
      return cookie.split(';')[0]
    })
    .join('; ')
  let tokenRedirectUri: string | null = null

  stubGoogleTokenEndpoint(authorizeRedirectUri, (redirectUri) => {
    tokenRedirectUri = redirectUri
  })

  const callbackQuery = new URLSearchParams({
    state: authorizeUrl.searchParams.get('state') ?? '',
    code: 'test-authorization-code',
  })
  const callbackResponse = await auth.handler(toWorkerRequest(
    `/api/auth/callback/google?${callbackQuery}`,
    { headers: { cookie: cookies } },
    options.correctScheme,
  ))
  const sessionCookieSet = callbackResponse.headers.getSetCookie()
    .some((cookie) => {
      return cookie.startsWith('better-auth.session_token=')
    })

  return {
    authorizeRedirectUri,
    tokenRedirectUri,
    callbackLocation: callbackResponse.headers.get('location'),
    sessionCookieSet,
    database,
  }
}

describe('Google sign-in code exchange behind the Workers request URL', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reproduces the incident: an http request URL sends a different '
    + 'redirect_uri and ends on invalid_code', async () => {
    const result = await runGoogleSignIn({ correctScheme: false })

    expect(result.authorizeRedirectUri)
      .toBe(`${PRODUCTION_BASE_URL}/api/auth/callback/google`)
    expect(result.tokenRedirectUri)
      .toBe(`${WORKER_REPORTED_ORIGIN}/api/auth/callback/google`)
    expect(result.callbackLocation).toContain('error=invalid_code')
    expect(result.sessionCookieSet).toBe(false)
  })

  it('signs a new Google user up when the platform scheme is restored',
    async () => {
      const result = await runGoogleSignIn({ correctScheme: true })

      expect(result.tokenRedirectUri).toBe(result.authorizeRedirectUri)
      expect(result.callbackLocation).toBe('/chats/new')
      expect(result.sessionCookieSet).toBe(true)
      expect(result.database.user).toHaveLength(1)
      expect(result.database.account).toEqual([
        expect.objectContaining({
          providerId: 'google',
          accountId: 'google-subject-1',
        }),
      ])
    })

  it('links Google to an existing verified email account', async () => {
    const result = await runGoogleSignIn({
      correctScheme: true,
      existingCredentialUser: { emailVerified: true },
    })

    expect(result.callbackLocation).toBe('/chats/new')
    expect(result.sessionCookieSet).toBe(true)
    expect(result.database.user).toHaveLength(1)
    expect(
      result.database.account
        .map((account) => {
          return account.providerId
        })
        .sort(),
    ).toEqual(['credential', 'google'])
  })

  it('refuses to link Google to an unverified email account', async () => {
    const result = await runGoogleSignIn({
      correctScheme: true,
      existingCredentialUser: { emailVerified: false },
    })

    expect(result.callbackLocation).toContain('error=account_not_linked')
    expect(result.sessionCookieSet).toBe(false)
    expect(result.database.user).toHaveLength(1)
    expect(result.database.account).toEqual([
      expect.objectContaining({ providerId: 'credential' }),
    ])
  })
})
