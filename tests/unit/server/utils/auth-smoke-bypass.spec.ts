import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captcha } from 'better-auth/plugins'
import {
  AUTH_SMOKE_HEADER,
  isAuthSmokeSignIn,
  readAuthSmokeSecrets,
  secretsMatch,
  withAuthSmokeBypass,
} from '~~/server/utils/auth-smoke-bypass'

const mocks = vi.hoisted(() => ({
  loggerSet: vi.fn(),
}))

vi.mock('~~/server/utils/files/logger', () => ({
  resolveServerLogger: () => ({ set: mocks.loggerSet }),
}))

const SMOKE_EMAIL = 'smoke-account@example.test'
const SMOKE_TOKEN = 'test-smoke-token-0123456789abcdef0123456789'
const SIGN_IN_URL = 'https://besidka.com/api/auth/sign-in/email'

const smokeConfig = {
  authSmokeEmail: SMOKE_EMAIL,
  authSmokeToken: SMOKE_TOKEN,
}

function signInRequest(options: {
  url?: string
  method?: string
  token?: string
  email?: unknown
  padding?: string
} = {}): Request {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }

  if (options.token !== undefined) {
    headers[AUTH_SMOKE_HEADER] = options.token
  }

  return new Request(options.url ?? SIGN_IN_URL, {
    method: options.method ?? 'POST',
    headers,
    body: JSON.stringify({
      email: options.email ?? SMOKE_EMAIL,
      password: 'not-checked-here',
      padding: options.padding,
    }),
  })
}

function turnstilePlugin() {
  return captcha({
    provider: 'cloudflare-turnstile',
    secretKey: 'turnstile-secret',
    endpoints: ['/sign-up/email', '/sign-in/email'],
  })
}

async function runPlugin(
  config: Record<string, string>,
  request: Request,
): Promise<Response | undefined> {
  const plugin = withAuthSmokeBypass(turnstilePlugin(), config)
  const logger = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }
  const result = await plugin.onRequest?.(
    request,
    { baseURL: 'http://localhost/api/auth', options: {}, logger } as never,
  ) as { response?: Response } | undefined

  return result?.response
}

describe('auth smoke bypass', () => {
  let siteVerify: ReturnType<typeof vi.fn>

  beforeEach(() => {
    siteVerify = vi.fn(async () => Response.json({ success: false }))
    vi.stubGlobal('fetch', siteVerify)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('skips Turnstile only for the smoke account with the smoke token',
    async () => {
      const response = await runPlugin(
        smokeConfig,
        signInRequest({ token: SMOKE_TOKEN }),
      )

      expect(response).toBeUndefined()
      expect(siteVerify).not.toHaveBeenCalled()
      expect(mocks.loggerSet).toHaveBeenCalledWith({
        attributes: { authSmoke: { smokeBypass: true } },
      })
    })

  it('matches the email without regard to case or spaces', async () => {
    const response = await runPlugin(
      smokeConfig,
      signInRequest({
        token: SMOKE_TOKEN,
        email: ` ${SMOKE_EMAIL.toUpperCase()} `,
      }),
    )

    expect(response).toBeUndefined()
  })

  it('keeps Turnstile for the smoke token with another email', async () => {
    const response = await runPlugin(
      smokeConfig,
      signInRequest({ token: SMOKE_TOKEN, email: 'someone@example.test' }),
    )

    expect(response?.status).toBe(400)
    expect(mocks.loggerSet).toHaveBeenCalledWith({
      attributes: { authSmoke: { smokeBypass: false } },
    })
  })

  it('keeps Turnstile for the smoke email with a wrong token', async () => {
    const response = await runPlugin(
      smokeConfig,
      signInRequest({ token: `${SMOKE_TOKEN}x` }),
    )

    expect(response?.status).toBe(400)
  })

  it('keeps Turnstile on other captcha endpoints', async () => {
    const response = await runPlugin(
      smokeConfig,
      signInRequest({
        url: 'https://besidka.com/api/auth/sign-up/email',
        token: SMOKE_TOKEN,
      }),
    )

    expect(response?.status).toBe(400)
  })

  it('keeps Turnstile for requests that only look like the smoke sign-in',
    async () => {
      const lookalikes = [
        signInRequest({ token: SMOKE_TOKEN, url: `${SIGN_IN_URL}/` }),
        signInRequest({ token: SMOKE_TOKEN, method: 'PUT' }),
        signInRequest({ token: SMOKE_TOKEN, email: [SMOKE_EMAIL] }),
        signInRequest({ token: SMOKE_TOKEN, email: { value: SMOKE_EMAIL } }),
        signInRequest({ token: SMOKE_TOKEN, padding: 'x'.repeat(5000) }),
      ]

      for (const request of lookalikes) {
        expect(await isAuthSmokeSignIn(
          request,
          readAuthSmokeSecrets(smokeConfig),
        )).toBe(false)
      }
    })

  it('is off when either secret is unset or the token is short',
    async () => {
      for (const config of [
        { authSmokeEmail: SMOKE_EMAIL },
        { authSmokeToken: SMOKE_TOKEN },
        { authSmokeEmail: SMOKE_EMAIL, authSmokeToken: 'too-short' },
      ]) {
        const response = await runPlugin(
          config,
          signInRequest({ token: config.authSmokeToken ?? SMOKE_TOKEN }),
        )

        expect(response?.status).toBe(400)
      }
    })

  it('leaves requests without the header to Turnstile and logs nothing',
    async () => {
      const response = await runPlugin(smokeConfig, signInRequest())

      expect(response?.status).toBe(400)
      expect(mocks.loggerSet).not.toHaveBeenCalled()
    })

  it('never logs the email or the token', async () => {
    await runPlugin(smokeConfig, signInRequest({ token: SMOKE_TOKEN }))
    await runPlugin(
      smokeConfig,
      signInRequest({ token: 'wrong', email: 'other@example.test' }),
    )

    const logged = JSON.stringify(mocks.loggerSet.mock.calls)

    expect(logged).not.toContain(SMOKE_EMAIL)
    expect(logged).not.toContain(SMOKE_TOKEN)
    expect(logged).not.toContain('other@example.test')
  })

  it('leaves the request body readable for Better Auth', async () => {
    const request = signInRequest({ token: SMOKE_TOKEN })

    expect(await isAuthSmokeSignIn(
      request,
      readAuthSmokeSecrets(smokeConfig),
    )).toBe(true)
    expect(await request.json()).toMatchObject({ email: SMOKE_EMAIL })
  })
})

describe('secretsMatch', () => {
  it('matches equal values and rejects different ones', async () => {
    expect(await secretsMatch(SMOKE_TOKEN, SMOKE_TOKEN)).toBe(true)
    expect(await secretsMatch(`${SMOKE_TOKEN}0`, SMOKE_TOKEN)).toBe(false)
    expect(await secretsMatch('', SMOKE_TOKEN)).toBe(false)
  })
})
