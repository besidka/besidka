import { generateKeyPairSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PREVIEW_ORIGIN,
  createTotpCode,
  exportPublicKey,
  openSession,
  readPublicKey,
  sealSession,
  signIn,
} from '../../../scripts/ci/preview-sign-in.mjs'
import {
  createCookieFile,
  createStorageState,
  resolveHost,
} from '../../../scripts/preview-sign-in.mjs'

const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const account = {
  email: 'test@example.com',
  password: 'the-password',
  totpSecret: RFC_SECRET,
}
const session = {
  expiresAt: '2026-12-24T00:00:00.000Z',
  cookies: [{ name: 'better-auth.session_token', value: 'token.signature' }],
}

function answer(body: unknown, cookies: string[] = [], status = 200) {
  const headers = new Headers({ 'content-type': 'application/json' })

  for (const cookie of cookies) {
    headers.append('set-cookie', cookie)
  }

  return new Response(JSON.stringify(body), { status, headers })
}

function mockFetch(...answers: Response[]) {
  const fetchMock = vi.fn()

  for (const response of answers) {
    fetchMock.mockResolvedValueOnce(response)
  }

  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createTotpCode', () => {
  it.each([
    [59_000, '287082'],
    [1_111_111_109_000, '081804'],
    [20_000_000_000_000, '353130'],
  ])('matches the RFC 6238 vector at %d ms', (now, code) => {
    expect(createTotpCode(RFC_SECRET, now)).toBe(code)
  })

  it('reads the secret from an otpauth URI', () => {
    const uri = `otpauth://totp/Besidka:a?secret=${RFC_SECRET}&issuer=Besidka`

    expect(createTotpCode(uri, 59_000)).toBe('287082')
  })

  it('refuses an otpauth URI without a secret', () => {
    expect(() => createTotpCode('otpauth://totp/Besidka:a?issuer=Besidka'))
      .toThrow('has no secret')
  })

  it('does not repeat a malformed secret in the error', () => {
    expect(() => createTotpCode('not-base32-0189'))
      .toThrow(/^PREVIEW_TEST_TOTP_SECRET is not base32$/)
  })
})

describe('sealSession', () => {
  it('opens only with the key it was sealed to', () => {
    const keys = generateKeyPairSync('x25519')
    const sealed = sealSession(session, exportPublicKey(keys.publicKey))

    expect(sealed).not.toContain('token')
    expect(openSession(sealed, keys)).toEqual(session)
    expect(() => openSession(sealed, generateKeyPairSync('x25519'))).toThrow()
  })

  it('refuses a changed message', () => {
    const keys = generateKeyPairSync('x25519')
    const parts = sealSession(session, exportPublicKey(keys.publicKey))
      .split('.')

    parts[2] = Buffer.alloc(20).toString('base64url')

    expect(() => openSession(parts.join('.'), keys)).toThrow()
  })

  it.each([undefined, '', 'x'.repeat(59), `${'a'.repeat(58)}\n`])(
    'refuses the public key %j',
    (value) => {
      expect(() => readPublicKey(value)).toThrow()
    },
  )

  it('refuses a key of another type', () => {
    const { publicKey } = generateKeyPairSync('ed25519')

    expect(() => readPublicKey(exportPublicKey(publicKey)))
      .toThrow('not an X25519 key')
  })
})

describe('signIn', () => {
  it('signs in with TOTP and keeps only the session cookies', async () => {
    const fetchMock = mockFetch(
      answer({ twoFactorRedirect: true }, [
        'better-auth.two_factor=challenge; Path=/',
        'better-auth.dont_remember=true.signature; Path=/',
      ]),
      answer({}, [
        'better-auth.session_token=token.signature; Path=/',
        'better-auth.session_data=cache; Path=/',
        'better-auth.two_factor=; Max-Age=0; Path=/',
      ]),
      answer({
        user: { email: account.email },
        session: { expiresAt: session.expiresAt },
      }),
    )
    const result = await signIn(account)

    expect(result.expiresAt).toBe(session.expiresAt)
    expect(result.cookies.map(({ name }) => name)).toEqual([
      'better-auth.dont_remember',
      'better-auth.session_token',
    ])
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${PREVIEW_ORIGIN}/api/auth/sign-in/email`,
      `${PREVIEW_ORIGIN}/api/auth/two-factor/verify-totp`,
      `${PREVIEW_ORIGIN}/api/auth/get-session`,
    ])
    expect(fetchMock.mock.calls[1]![1].headers.cookie)
      .toContain('better-auth.two_factor=challenge')
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).rememberMe).toBe(false)

    for (const [, options] of fetchMock.mock.calls) {
      expect(options.redirect).toBe('error')
    }
  })

  it('names only the step, the status and the code of a failure', async () => {
    mockFetch(answer({
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'the-password',
    }, [], 401))

    await expect(signIn(account))
      .rejects.toThrow(/^Sign-in answered 401 INVALID_EMAIL_OR_PASSWORD$/)

    mockFetch(answer({ code: 'the-password' }, [], 500))

    await expect(signIn(account)).rejects.toThrow(/^Sign-in answered 500$/)
  })

  it('refuses the session of another account', async () => {
    mockFetch(
      answer({}, ['better-auth.session_token=token; Path=/']),
      answer({ user: { email: 'other@example.com' }, session: {} }),
    )

    await expect(signIn(account)).rejects.toThrow('no session')
  })
})

describe('client', () => {
  it('accepts only preview hosts', () => {
    expect(resolveHost('1458')).toBe('pr-1458-besidka.chernenko.workers.dev')
    expect(resolveHost('preview')).toBe('preview-besidka.chernenko.workers.dev')

    for (const target of [undefined, '', '0', 'besidka.com', '1.evil.dev/']) {
      expect(() => resolveHost(target)).toThrow('Usage')
    }
  })

  it('limits the cookies to the one preview host', () => {
    const host = resolveHost('7')
    const [cookie] = createStorageState(session, host).cookies

    expect(cookie).toMatchObject({
      name: 'better-auth.session_token',
      domain: 'pr-7-besidka.chernenko.workers.dev',
      secure: true,
      httpOnly: true,
    })
    expect(createCookieFile(session, host)).toContain(
      '#HttpOnly_pr-7-besidka.chernenko.workers.dev\tFALSE\t/\tTRUE\t0\t'
      + 'better-auth.session_token\ttoken.signature\n',
    )
  })
})

describe('preview-sign-in.yml', () => {
  const { on, jobs } = parse(
    readFileSync('.github/workflows/preview-sign-in.yml', 'utf8'),
  )
  const job = jobs['sign-in']

  it('runs only from main, in the environment that holds the account', () => {
    expect(Object.keys(on)).toEqual(['workflow_dispatch'])
    expect(job.if).toBe('github.ref == \'refs/heads/main\'')
    expect(job.environment).toBe('preview-sign-in')
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(job.steps[0].with.ref).toBe('main')
  })

  it('takes nothing but the public key, so the host cannot be chosen', () => {
    expect(Object.keys(on.workflow_dispatch.inputs)).toEqual(['public-key'])
    expect(new URL(PREVIEW_ORIGIN).host)
      .toBe('preview-besidka.chernenko.workers.dev')
  })
})
