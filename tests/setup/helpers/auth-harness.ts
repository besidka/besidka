import { createHash, randomBytes } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { CryptoKey as JoseCryptoKey, JWK } from 'jose'
import { vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import {
  createMemoryExtractionTestDb,
} from './memory-extraction-db'
import type { MemoryExtractionTestDb } from './memory-extraction-db'

export const PRODUCTION_ORIGIN = 'https://besidka.com'
export const GOOGLE_CLIENT_ID = 'test-google-client.apps.googleusercontent.com'
export const GOOGLE_CLIENT_SECRET = 'test-google-client-secret'
export const GITHUB_CLIENT_ID = 'test-github-client-id'
export const GITHUB_CLIENT_SECRET = 'test-github-client-secret'
export const AUTH_SECRET = 'auth-harness-secret-with-more-than-32-chars'

export const GOOGLE_AUTHORIZE_URL
  = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
export const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize'
export const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token'
export const GITHUB_USER_URL = 'https://api.github.com/user'
export const GITHUB_EMAILS_URL = 'https://api.github.com/user/emails'
export const TURNSTILE_SITEVERIFY_URL
  = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

export type SocialProviderId = 'google' | 'github'

export interface ProviderIdentity {
  subject: string
  email: string
  name: string
  emailVerified: boolean
}

export interface IssuedCode {
  code: string
  provider: SocialProviderId
  codeChallenge: string
  redirectUri: string
  identity: ProviderIdentity
}

export interface ProviderCall {
  url: string
  method: string
  rejectedReason: string | null
}

export interface FakeKv {
  values: Map<string, string>
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string) => Promise<void>
  delete: (key: string) => Promise<void>
  list: () => Promise<{ keys: { name: string }[], list_complete: boolean }>
}

export interface AuthHarnessOptions {
  origin?: string
  additionalAllowedHosts?: string
  turnstile?: boolean
  smokeSecrets?: { email: string, token: string }
  /** Answers for hosts that the harness does not know, or null. */
  outbound?: (request: Request) => Promise<Response | null>
}

export interface AuthRequestInit {
  method?: string
  body?: unknown
  cookie?: string
  headers?: Record<string, string>
}

type AuthRouteEvent = Record<string, unknown>

type AuthRouteFunction = (event: AuthRouteEvent) => Promise<Response>

type AuthRouteHandler = AuthRouteFunction & {
  handler: AuthRouteFunction
}

export interface AuthHarness {
  testDb: MemoryExtractionTestDb
  kv: FakeKv
  calls: ProviderCall[]
  unexpectedRequests: string[]
  issueCode: (input: Omit<IssuedCode, 'code'>) => string
  request: (path: string, init?: AuthRequestInit) => Promise<Response>
  close: () => void
}

function createFakeKv(): FakeKv {
  const values = new Map<string, string>()

  return {
    values,
    async get(key) {
      return values.get(key) ?? null
    },
    async put(key, value) {
      values.set(key, value)
    },
    async delete(key) {
      values.delete(key)
    },
    async list() {
      return {
        keys: [...values.keys()].map(name => ({ name })),
        list_complete: true,
      }
    },
  }
}

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url')
}

export function pkceChallengeOf(verifier: string): string {
  return base64Url(createHash('sha256').update(verifier).digest())
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function readBasicCredentials(
  header: string | null,
): { clientId: string, clientSecret: string } | null {
  if (!header?.startsWith('Basic ')) {
    return null
  }

  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8')
  const separator = decoded.indexOf(':')

  return {
    clientId: decodeURIComponent(decoded.slice(0, separator)),
    clientSecret: decodeURIComponent(decoded.slice(separator + 1)),
  }
}

interface GoogleSigningKey {
  privateKey: JoseCryptoKey
  publicJwk: JWK
}

async function createGoogleSigningKey(): Promise<GoogleSigningKey> {
  const { privateKey, publicKey } = await generateKeyPair('RS256', {
    extractable: true,
  })
  const publicJwk = await exportJWK(publicKey)

  return {
    privateKey,
    publicJwk: {
      ...publicJwk,
      kid: 'auth-harness-key',
      alg: 'RS256',
      use: 'sig',
    },
  }
}

async function signGoogleIdToken(
  key: GoogleSigningKey,
  identity: ProviderIdentity,
): Promise<string> {
  return new SignJWT({
    email: identity.email,
    email_verified: identity.emailVerified,
    name: identity.name,
    picture: 'https://lh3.googleusercontent.com/a/test-avatar',
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'auth-harness-key' })
    .setIssuer('https://accounts.google.com')
    .setAudience(GOOGLE_CLIENT_ID)
    .setSubject(identity.subject)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key.privateKey)
}

interface TokenRequestExpectation {
  provider: SocialProviderId
  clientId: string
  clientSecret: string
}

function validateTokenRequest(
  body: URLSearchParams,
  authorization: string | null,
  issued: IssuedCode | undefined,
  expectation: TokenRequestExpectation,
): string | null {
  if (!issued || issued.provider !== expectation.provider) {
    return 'unknown authorization code'
  }

  if (body.get('grant_type') !== 'authorization_code') {
    return `grant_type was ${body.get('grant_type')}`
  }

  if (body.get('redirect_uri') !== issued.redirectUri) {
    return `redirect_uri ${body.get('redirect_uri')} does not match `
      + `the authorization request (${issued.redirectUri})`
  }

  const basic = readBasicCredentials(authorization)
  const clientId = basic?.clientId ?? body.get('client_id')
  const clientSecret = basic?.clientSecret ?? body.get('client_secret')

  if (clientId !== expectation.clientId) {
    return `client_id was ${clientId}`
  }

  if (clientSecret !== expectation.clientSecret) {
    return 'client_secret did not match'
  }

  const verifier = body.get('code_verifier')

  if (!verifier) {
    return 'code_verifier missing'
  }

  if (pkceChallengeOf(verifier) !== issued.codeChallenge) {
    return 'code_verifier does not match the S256 code_challenge'
  }

  return null
}

/**
 * Builds the real Better Auth instance from `server/utils/auth.ts` and serves
 * it through the real `server/api/auth/[...all].ts` route with a request
 * shaped like the one Nitro hands over on Workers: `event.req` reports the
 * URL as http, while the Worker was called on https. It runs against an
 * in-memory SQLite database replayed from the committed migrations, a fake KV
 * and strict fake Google and GitHub endpoints. A token request is answered
 * only when its code, redirect URI, client credentials and PKCE verifier all
 * match what the authorization request carried, the way the real providers
 * check them. Any other outbound request is recorded as unexpected and fails.
 */
export async function createAuthHarness(
  options: AuthHarnessOptions = {},
): Promise<AuthHarness> {
  const origin = options.origin ?? PRODUCTION_ORIGIN
  const testDb = createMemoryExtractionTestDb()
  const kv = createFakeKv()
  const calls: ProviderCall[] = []
  const unexpectedRequests: string[] = []
  const issuedCodes = new Map<string, IssuedCode>()
  const githubTokens = new Map<string, ProviderIdentity>()
  const googleKey = await createGoogleSigningKey()

  const runtimeConfig = {
    betterAuthSecret: AUTH_SECRET,
    encryptionKey: 'auth-harness-encryption-key',
    authAdditionalAllowedHosts: options.additionalAllowedHosts ?? '',
    googleClientId: GOOGLE_CLIENT_ID,
    googleClientSecret: GOOGLE_CLIENT_SECRET,
    githubClientId: GITHUB_CLIENT_ID,
    githubClientSecret: GITHUB_CLIENT_SECRET,
    turnstileSecretKey: options.turnstile ? 'test-turnstile-secret' : '',
    turnstileEnforced: Boolean(options.turnstile),
    authSmokeEmail: options.smokeSecrets?.email ?? '',
    authSmokeToken: options.smokeSecrets?.token ?? '',
    public: {
      baseUrl: PRODUCTION_ORIGIN,
      turnstileSiteKey: options.turnstile ? 'test-turnstile-site-key' : '',
      e2eTestHooksEnabled: false,
      cookieConsent: undefined,
    },
  }

  async function handleGoogleToken(request: Request): Promise<Response> {
    const body = new URLSearchParams(await request.text())
    const issued = issuedCodes.get(body.get('code') ?? '')
    const rejectedReason = validateTokenRequest(
      body,
      request.headers.get('authorization'),
      issued,
      {
        provider: 'google',
        clientId: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
      },
    )

    calls.push({ url: GOOGLE_TOKEN_URL, method: 'POST', rejectedReason })

    if (rejectedReason || !issued) {
      return jsonResponse(400, {
        error: 'invalid_grant',
        error_description: 'Bad Request',
      })
    }

    issuedCodes.delete(issued.code)

    return jsonResponse(200, {
      access_token: `google-access-${randomBytes(8).toString('hex')}`,
      expires_in: 3599,
      scope: 'openid https://www.googleapis.com/auth/userinfo.email '
        + 'https://www.googleapis.com/auth/userinfo.profile',
      token_type: 'Bearer',
      id_token: await signGoogleIdToken(googleKey, issued.identity),
    })
  }

  async function handleGithubToken(request: Request): Promise<Response> {
    const body = new URLSearchParams(await request.text())
    const issued = issuedCodes.get(body.get('code') ?? '')
    const rejectedReason = validateTokenRequest(
      body,
      request.headers.get('authorization'),
      issued,
      {
        provider: 'github',
        clientId: GITHUB_CLIENT_ID,
        clientSecret: GITHUB_CLIENT_SECRET,
      },
    )

    calls.push({ url: GITHUB_TOKEN_URL, method: 'POST', rejectedReason })

    if (rejectedReason || !issued) {
      return jsonResponse(200, {
        error: 'bad_verification_code',
        error_description: 'The code passed is incorrect or expired.',
      })
    }

    issuedCodes.delete(issued.code)

    const accessToken = `gho_${randomBytes(12).toString('hex')}`

    githubTokens.set(accessToken, issued.identity)

    return jsonResponse(200, {
      access_token: accessToken,
      token_type: 'bearer',
      scope: 'read:user,user:email',
    })
  }

  function githubIdentityOf(request: Request): ProviderIdentity | undefined {
    const authorization = request.headers.get('authorization') ?? ''
    const token = authorization.replace(/^Bearer\s+/i, '')

    return githubTokens.get(token)
  }

  async function handleOutbound(request: Request): Promise<Response> {
    const url = request.url.split('?')[0]!

    if (request.method === 'POST' && url === GOOGLE_TOKEN_URL) {
      return handleGoogleToken(request)
    }

    if (request.method === 'GET' && url === GOOGLE_CERTS_URL) {
      calls.push({ url, method: 'GET', rejectedReason: null })

      return jsonResponse(200, { keys: [googleKey.publicJwk] })
    }

    if (request.method === 'POST' && url === TURNSTILE_SITEVERIFY_URL) {
      calls.push({ url, method: 'POST', rejectedReason: 'captcha refused' })

      return jsonResponse(200, {
        'success': false,
        'error-codes': ['invalid-input-response'],
      })
    }

    if (request.method === 'POST' && url === GITHUB_TOKEN_URL) {
      return handleGithubToken(request)
    }

    if (request.method === 'GET' && url === GITHUB_USER_URL) {
      const identity = githubIdentityOf(request)

      calls.push({
        url,
        method: 'GET',
        rejectedReason: identity ? null : 'unknown access token',
      })

      if (!identity) {
        return jsonResponse(401, { message: 'Bad credentials' })
      }

      return jsonResponse(200, {
        id: Number(identity.subject),
        login: 'octo-tester',
        name: identity.name,
        email: null,
        avatar_url: 'https://avatars.githubusercontent.com/u/1',
      })
    }

    if (request.method === 'GET' && url === GITHUB_EMAILS_URL) {
      const identity = githubIdentityOf(request)

      calls.push({
        url,
        method: 'GET',
        rejectedReason: identity ? null : 'unknown access token',
      })

      if (!identity) {
        return jsonResponse(401, { message: 'Bad credentials' })
      }

      return jsonResponse(200, [{
        email: identity.email,
        primary: true,
        verified: identity.emailVerified,
        visibility: 'private',
      }])
    }

    const answer = await options.outbound?.(request)

    if (answer) {
      return answer
    }

    unexpectedRequests.push(`${request.method} ${url}`)

    throw new TypeError(`Unexpected outbound request: ${request.method} ${url}`)
  }

  vi.stubGlobal('fetch', vi.fn(async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    return handleOutbound(new Request(input, init))
  }))
  const nuxtRuntimeConfig = (await import('#app/nuxt'))
    .useRuntimeConfig() as unknown as Record<string, unknown> & {
      public: Record<string, unknown>
    }

  Object.assign(nuxtRuntimeConfig, {
    ...runtimeConfig,
    public: { ...nuxtRuntimeConfig.public, ...runtimeConfig.public },
  })
  vi.stubGlobal('useRuntimeConfig', () => nuxtRuntimeConfig)
  vi.stubGlobal('useDb', () => testDb.db)
  vi.stubGlobal('useKV', () => kv)
  vi.stubGlobal('useEvent', () => {
    throw new Error('No request context in the auth harness')
  })

  const helpers = await Promise.all([
    import('~~/server/utils/auth-secondary-storage'),
    import('~~/server/utils/auth-rate-limit'),
    import('~~/server/utils/auth-captcha'),
    import('~~/server/utils/files/logger'),
    import('~~/server/utils/evlog-attributes'),
  ])
  const [
    secondaryStorage,
    rateLimit,
    captcha,
    logger,
    attributes,
  ] = helpers

  vi.stubGlobal(
    'createAuthSecondaryStorage',
    secondaryStorage.createAuthSecondaryStorage,
  )
  vi.stubGlobal(
    'createAuthRateLimitStorage',
    rateLimit.createAuthRateLimitStorage,
  )
  vi.stubGlobal('authRateLimitDefaults', rateLimit.authRateLimitDefaults)
  vi.stubGlobal('getCaptchaOptions', captcha.getCaptchaOptions)
  vi.stubGlobal('resolveServerLogger', logger.resolveServerLogger)
  vi.stubGlobal('exceptionMessage', attributes.exceptionMessage)
  vi.stubGlobal('sendTemplateEmail', vi.fn(async () => {}))

  const { useServerAuth, dropServerAuth } = await import(
    '~~/server/utils/auth'
  )

  vi.stubGlobal('useServerAuth', useServerAuth)
  vi.stubGlobal('dropServerAuth', dropServerAuth)

  const authRoute = (await import('~~/server/api/auth/[...all]'))
    .default as unknown as AuthRouteHandler

  function issueCode(input: Omit<IssuedCode, 'code'>): string {
    const code = `code-${randomBytes(12).toString('hex')}`

    issuedCodes.set(code, { ...input, code })

    return code
  }

  async function request(
    path: string,
    init: AuthRequestInit = {},
  ): Promise<Response> {
    const headers = new Headers({ origin, ...init.headers })

    if (init.body !== undefined) {
      headers.set('content-type', 'application/json')
    }

    if (init.cookie) {
      headers.set('cookie', init.cookie)
    }

    const platformUrl = new URL(`${origin}${path}`)
    const nitroReportedUrl = new URL(platformUrl)

    nitroReportedUrl.protocol = 'http:'

    const workerRequest = new Request(nitroReportedUrl, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'manual',
    })
    const event = {
      req: workerRequest,
      url: nitroReportedUrl,
      path: `${nitroReportedUrl.pathname}${nitroReportedUrl.search}`,
      method: workerRequest.method,
      context: { cloudflare: { url: platformUrl } },
    }
    const handle = typeof authRoute === 'function'
      ? authRoute
      : authRoute.handler

    return await handle(event)
  }

  return {
    testDb,
    kv,
    calls,
    unexpectedRequests,
    issueCode,
    request,
    close: testDb.close,
  }
}

/**
 * Creates a user without a request. Better Auth itself refuses that, because
 * `validateUserInfo` in `server/utils/auth.ts` needs the request.
 */
export async function insertAuthUser(
  db: MemoryExtractionTestDb['db'],
  user: { name: string, email: string, emailVerified: boolean },
): Promise<{ id: string, email: string }> {
  const [created] = await db.insert(schema.users).values(user).returning()

  return { id: String(created!.id), email: created!.email }
}

/**
 * Collapses the `Set-Cookie` headers of a response into one `Cookie` request
 * header, merged over an earlier cookie header so a later response wins.
 */
export function mergeCookies(
  previous: string,
  response: Response,
): string {
  const jar = new Map<string, string>()

  for (const part of previous.split(';')) {
    const [name, ...rest] = part.trim().split('=')

    if (name) {
      jar.set(name, rest.join('='))
    }
  }

  for (const setCookie of response.headers.getSetCookie()) {
    const [pair] = setCookie.split(';')
    const [name, ...rest] = pair!.split('=')
    const value = rest.join('=')

    if (!name) {
      continue
    }

    if (value === '' || /max-age=0/i.test(setCookie)) {
      jar.delete(name)
      continue
    }

    jar.set(name, value)
  }

  return [...jar.entries()]
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
}
