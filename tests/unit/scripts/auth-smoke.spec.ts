import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SMOKE_TOKEN_HEADER,
  checkCallbackRedirect,
  checkMetadataUrls,
  checkSocialStart,
  runAuthSmoke,
} from '../../../scripts/ci/auth-smoke.mjs'

const BASE_URL = 'https://besidka.com'
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

function startUrl(
  provider: 'google' | 'github',
  overrides: Record<string, string> = {},
): string {
  const authorizeUrl = provider === 'google'
    ? 'https://accounts.google.com/o/oauth2/v2/auth'
    : 'https://github.com/login/oauth/authorize'
  const params = new URLSearchParams({
    client_id: 'client-id',
    response_type: 'code',
    redirect_uri: `${BASE_URL}/api/auth/callback/${provider}`,
    state: 'a'.repeat(32),
    code_challenge_method: 'S256',
    code_challenge: CHALLENGE,
    ...overrides,
  })

  return `${authorizeUrl}?${params.toString()}`
}

function metadata(origin: string) {
  return {
    issuer: BASE_URL,
    authorization_endpoint: `${origin}/api/auth/oauth2/authorize`,
    token_endpoint: `${origin}/api/auth/oauth2/token`,
    jwks_uri: `${origin}/api/auth/jwks`,
  }
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('checkSocialStart', () => {
  it('accepts a provider URL with the https callback, state and S256', () => {
    expect(checkSocialStart('google', BASE_URL, { url: startUrl('google') }))
      .toEqual([])
    expect(checkSocialStart('github', BASE_URL, { url: startUrl('github') }))
      .toEqual([])
  })

  it('flags an http redirect URI', () => {
    const url = startUrl('google', {
      redirect_uri: 'http://besidka.com/api/auth/callback/google',
    })

    expect(checkSocialStart('google', BASE_URL, { url })).toEqual([
      expect.stringContaining('redirect_uri is http://besidka.com'),
    ])
  })

  it('flags a missing PKCE challenge, state and client id', () => {
    const url = startUrl('github', {
      code_challenge: '',
      code_challenge_method: 'plain',
      state: '',
      client_id: '',
    })

    expect(checkSocialStart('github', BASE_URL, { url })).toHaveLength(4)
  })

  it('flags an answer without a provider URL', () => {
    expect(checkSocialStart('google', BASE_URL, {})).toEqual([
      'google: sign-in start returned no provider URL',
    ])
  })
})

describe('checkCallbackRedirect', () => {
  const errorPage = `${BASE_URL}/api/auth/error?error=state_mismatch`

  it('accepts a refusal that stays on the https origin', () => {
    expect(checkCallbackRedirect(BASE_URL, 302, errorPage)).toEqual([])
    expect(checkCallbackRedirect(
      BASE_URL,
      302,
      '/api/auth/error?error=state_mismatch',
    )).toEqual([])
  })

  it('flags the http redirect served from 2026-11-21 to 2026-11-28', () => {
    expect(checkCallbackRedirect(
      BASE_URL,
      302,
      'http://besidka.com/api/auth/error?error=state_mismatch',
    )).toEqual([
      'redirects to http://besidka.com/api/auth/error?error=state_mismatch, '
      + `expected ${BASE_URL}/…`,
    ])
  })

  it('flags a protocol-relative redirect to another host', () => {
    expect(checkCallbackRedirect(
      BASE_URL,
      302,
      '//evil.test/api/auth/error?error=state_mismatch',
    )).toEqual([
      'redirects to //evil.test/api/auth/error?error=state_mismatch, '
      + `expected ${BASE_URL}/…`,
    ])
  })

  it('flags a callback that does not redirect or does not fail', () => {
    expect(checkCallbackRedirect(BASE_URL, 500, null)).toEqual([
      'answered 500, expected a redirect',
    ])
    expect(checkCallbackRedirect(BASE_URL, 302, `${BASE_URL}/chats/new`))
      .toEqual(['a made-up state did not fail'])
  })
})

describe('checkMetadataUrls', () => {
  it('accepts https endpoints on the checked host', () => {
    expect(checkMetadataUrls(BASE_URL, metadata(BASE_URL))).toEqual([])
  })

  it('flags every http endpoint, as served from 2026-11-21', () => {
    expect(checkMetadataUrls(BASE_URL, metadata('http://besidka.com')))
      .toHaveLength(3)
  })

  it('flags a lookalike host and a missing endpoint', () => {
    const document = {
      ...metadata(BASE_URL),
      jwks_uri: 'https://besidka.com.evil.test/api/auth/jwks',
      token_endpoint: undefined,
    }

    expect(checkMetadataUrls(BASE_URL, document)).toEqual([
      'token_endpoint is missing',
      'jwks_uri is https://besidka.com.evil.test/api/auth/jwks, '
      + `expected ${BASE_URL}/…`,
    ])
  })

  it('flags a document that is not JSON', () => {
    expect(checkMetadataUrls(BASE_URL, null)).toEqual(['not a JSON object'])
  })
})

describe('runAuthSmoke', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubHost(options: { signInStatus?: number } = {}) {
    const requests: { url: string, headers: Headers }[] = []

    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const headers = new Headers(init.headers)

      requests.push({ url: input, headers })

      if (url.pathname === '/api/auth/sign-in/social') {
        const { provider } = JSON.parse(String(init.body))

        return jsonResponse({ url: startUrl(provider), redirect: false })
      }

      if (url.pathname.startsWith('/api/auth/callback/')) {
        return new Response(null, {
          status: 302,
          headers: {
            location: `${BASE_URL}/api/auth/error?error=state_mismatch`,
          },
        })
      }

      if (url.pathname.startsWith('/.well-known/')) {
        return jsonResponse(metadata(BASE_URL))
      }

      if (url.pathname === '/api/auth/sign-in/email') {
        return jsonResponse(
          { token: 'session-token' },
          options.signInStatus ?? 200,
          { 'set-cookie': 'session=abc; Path=/; HttpOnly' },
        )
      }

      if (url.pathname === '/api/auth/get-session') {
        return jsonResponse({ user: { email: 'smoke@example.com' } })
      }

      if (url.pathname === '/api/auth/sign-out') {
        return jsonResponse({ success: true })
      }

      return jsonResponse({}, 404)
    }))

    return requests
  }

  it('passes every check and sends the smoke token on email sign-in',
    async () => {
      const requests = stubHost()
      const results = await runAuthSmoke({
        baseUrl: BASE_URL,
        requireSignIn: true,
        account: {
          email: 'smoke@example.com',
          password: 'smoke-password',
          token: 'smoke-token',
        },
      })

      expect(results.every(result => result.problems?.length === 0))
        .toBe(true)

      const signIn = requests.find((request) => {
        return request.url.endsWith('/api/auth/sign-in/email')
      })

      expect(signIn?.headers.get(SMOKE_TOKEN_HEADER)).toBe('smoke-token')

      const session = requests.find((request) => {
        return request.url.endsWith('/api/auth/get-session')
      })

      expect(session?.headers.get('cookie')).toBe('session=abc')
    })

  it('skips the email sign-in when the account is not configured', async () => {
    stubHost()

    const results = await runAuthSmoke({
      baseUrl: BASE_URL,
      requireSignIn: false,
      account: {},
    })

    expect(results.at(-1)).toEqual({
      name: 'email and password sign-in',
      skipped: 'the smoke account secrets are not set',
    })
  })

  it('never sends the credentials to another host', async () => {
    const requests = stubHost()
    const results = await runAuthSmoke({
      baseUrl: 'http://besidka.com',
      requireSignIn: true,
      account: { email: 'smoke@example.com', password: 'smoke-password' },
    })

    expect(results.at(-1)).toEqual({
      name: 'email and password sign-in',
      skipped: `credentials are only sent to ${BASE_URL}`,
    })
    expect(requests.some((request) => {
      return request.url.endsWith('/api/auth/sign-in/email')
    })).toBe(false)
  })

  it('matches the session email without regard to case', async () => {
    stubHost()

    const results = await runAuthSmoke({
      baseUrl: BASE_URL,
      requireSignIn: true,
      account: { email: 'Smoke@Example.com', password: 'smoke-password' },
    })

    expect(results.at(-1)?.problems).toEqual([])
  })

  it('fails when the account is required but not configured', async () => {
    stubHost()

    const results = await runAuthSmoke({
      baseUrl: BASE_URL,
      requireSignIn: true,
      account: {},
    })

    expect(results.at(-1)?.problems).toHaveLength(1)
  })

  it('reports a refused email sign-in', async () => {
    stubHost({ signInStatus: 401 })

    const results = await runAuthSmoke({
      baseUrl: BASE_URL,
      requireSignIn: true,
      account: { email: 'smoke@example.com', password: 'wrong' },
    })

    expect(results.at(-1)?.problems).toEqual([
      'email sign-in answered 401',
    ])
  })
})
