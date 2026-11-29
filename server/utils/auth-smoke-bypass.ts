import type { BetterAuthPlugin } from 'better-auth'
import { resolveServerLogger } from '~~/server/utils/files/logger'

export const AUTH_SMOKE_HEADER = 'x-besidka-auth-smoke'
export const AUTH_SMOKE_MIN_TOKEN_LENGTH = 32

const AUTH_SMOKE_PATH_SUFFIX = '/sign-in/email'
const MAX_SIGN_IN_BODY_BYTES = 4096

interface AuthSmokeSecrets {
  email: string
  token: string
}

interface AuthSmokeConfig {
  authSmokeEmail?: string
  authSmokeToken?: string
}

type OnRequest = NonNullable<BetterAuthPlugin['onRequest']>

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/**
 * The synthetic smoke account and its token, from Worker secrets only. Null
 * when either is unset or the token is too short to resist guessing, which
 * turns the bypass off entirely.
 */
export function readAuthSmokeSecrets(
  config: AuthSmokeConfig,
): AuthSmokeSecrets | null {
  const email = normalizeEmail(config.authSmokeEmail ?? '')
  const token = config.authSmokeToken ?? ''

  if (!email || token.length < AUTH_SMOKE_MIN_TOKEN_LENGTH) {
    return null
  }

  return { email, token }
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  )

  return new Uint8Array(digest)
}

/**
 * Compares two secrets in time that depends on neither value: both are hashed
 * to 32 bytes first, so the comparison never stops early or leaks a length.
 */
export async function secretsMatch(
  candidate: string,
  expected: string,
): Promise<boolean> {
  const [candidateDigest, expectedDigest] = await Promise.all([
    sha256(candidate),
    sha256(expected),
  ])
  let difference = 0

  for (let index = 0; index < expectedDigest.length; index++) {
    difference |= candidateDigest[index]! ^ expectedDigest[index]!
  }

  return difference === 0
}

function declaresLargeBody(request: Request): boolean {
  const contentLength = Number(request.headers.get('content-length') ?? 0)

  return contentLength > MAX_SIGN_IN_BODY_BYTES
}

async function readSignInEmail(request: Request): Promise<string | null> {
  if (declaresLargeBody(request)) {
    return null
  }

  try {
    const bytes = await request.clone().arrayBuffer()

    if (bytes.byteLength > MAX_SIGN_IN_BODY_BYTES) {
      return null
    }

    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      email?: unknown
    }

    return typeof parsed.email === 'string'
      ? normalizeEmail(parsed.email)
      : null
  } catch {
    return null
  }
}

/**
 * True only for an email sign-in that carries the smoke token and is for the
 * smoke account. Both must match; anything else goes through Turnstile. The
 * body is read only after the token matches, so an anonymous caller cannot
 * make the Worker buffer it.
 */
export async function isAuthSmokeSignIn(
  request: Request,
  secrets: AuthSmokeSecrets | null,
): Promise<boolean> {
  const token = request.headers.get(AUTH_SMOKE_HEADER)

  if (!secrets || !token || request.method !== 'POST') {
    return false
  }

  if (!new URL(request.url).pathname.endsWith(AUTH_SMOKE_PATH_SUFFIX)) {
    return false
  }

  if (!await secretsMatch(token, secrets.token)) {
    return false
  }

  return await readSignInEmail(request) === secrets.email
}

/**
 * Lets the post-deploy smoke sign in past Turnstile with one synthetic
 * account (BES-490). Only the captcha step is skipped: the password check,
 * email verification and rate limits still apply. Off when the Worker
 * secrets are unset. Logs whether a request that claimed the bypass got it,
 * never the email or the token.
 */
export function withAuthSmokeBypass(
  captchaPlugin: BetterAuthPlugin,
  config: AuthSmokeConfig,
): BetterAuthPlugin {
  const verifyCaptcha = captchaPlugin.onRequest
  const secrets = readAuthSmokeSecrets(config)

  if (!verifyCaptcha) {
    return captchaPlugin
  }

  const onRequest: OnRequest = async (request, context) => {
    if (!request.headers.has(AUTH_SMOKE_HEADER)) {
      return verifyCaptcha(request, context)
    }

    const smokeBypass = await isAuthSmokeSignIn(request, secrets)

    resolveServerLogger().set({ attributes: { authSmoke: { smokeBypass } } })

    if (smokeBypass) {
      return
    }

    return verifyCaptcha(request, context)
  }

  return { ...captchaPlugin, onRequest }
}
