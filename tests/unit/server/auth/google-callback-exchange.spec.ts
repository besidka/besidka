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

interface FlowOptions {
  correctScheme: boolean
}

interface FlowResult {
  authorizeRedirectUri: string | null
  tokenRedirectUri: string | null
  callbackLocation: string | null
}

function createAuth() {
  return betterAuth({
    secret: TEST_SECRET,
    database: memoryAdapter({
      user: [],
      session: [],
      account: [],
      verification: [],
    }),
    baseURL: {
      allowedHosts: getAllowedHosts(PRODUCTION_BASE_URL),
      protocol: 'auto',
      fallback: PRODUCTION_BASE_URL,
    },
    socialProviders: {
      google: {
        clientId: 'test-client.apps.googleusercontent.com',
        clientSecret: 'test-client-secret',
        includeGrantedScopes: false,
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

async function runGoogleSignIn(options: FlowOptions): Promise<FlowResult> {
  const auth = createAuth()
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
  const cookies = signInResponse.headers.getSetCookie()
    .map((cookie) => {
      return cookie.split(';')[0]
    })
    .join('; ')
  let tokenRedirectUri: string | null = null

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)

    if (request.url !== GOOGLE_TOKEN_ENDPOINT) {
      throw new Error(`Unexpected fetch to ${request.url}`)
    }

    tokenRedirectUri = new URLSearchParams(await request.text())
      .get('redirect_uri')

    return Response.json(
      { error: 'invalid_grant', error_description: 'test stub' },
      { status: 400 },
    )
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

  return {
    authorizeRedirectUri: authorizeUrl.searchParams.get('redirect_uri'),
    tokenRedirectUri,
    callbackLocation: callbackResponse.headers.get('location'),
  }
}

describe('Google sign-in code exchange behind the Workers request URL', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reproduces the incident: an http request URL sends a different '
    + 'redirect_uri to the token endpoint', async () => {
    const result = await runGoogleSignIn({ correctScheme: false })

    expect(result.authorizeRedirectUri)
      .toBe(`${PRODUCTION_BASE_URL}/api/auth/callback/google`)
    expect(result.tokenRedirectUri)
      .toBe(`${WORKER_REPORTED_ORIGIN}/api/auth/callback/google`)
  })

  it('sends the authorize redirect_uri when the platform scheme is '
    + 'restored', async () => {
    const result = await runGoogleSignIn({ correctScheme: true })

    expect(result.tokenRedirectUri).toBe(result.authorizeRedirectUri)
    expect(result.callbackLocation)
      .toMatch(/^https:\/\/besidka\.com\/api\/auth\/error\?error=invalid_code/)
  })
})
