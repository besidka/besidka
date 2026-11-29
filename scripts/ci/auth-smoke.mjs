#!/usr/bin/env node

/**
 * Post-deploy sign-in smoke for a live Besidka host (BES-490).
 *
 * Checks, against the deployed Worker:
 * 1. Google and GitHub sign-in start: the provider URL, client id, the exact
 *    https callback `redirect_uri`, `state` and an S256 PKCE challenge.
 * 2. Google and GitHub callback with a made-up `state` and `code`: Better
 *    Auth must refuse it and redirect to its error page on the same https
 *    origin. It resolves that redirect from the request it sees, so an
 *    `http://` location means it sees the wrong scheme, which is exactly what
 *    broke the social callback from 2026-11-21 to 2026-11-28 (BES-489).
 * 3. OAuth metadata (`/.well-known/oauth-authorization-server`,
 *    `/.well-known/openid-configuration`): every endpoint is https on the
 *    same origin, for the same reason as the callback check.
 * 4. Email and password sign-in with the synthetic smoke account, when
 *    `AUTH_SMOKE_EMAIL` and `AUTH_SMOKE_PASSWORD` are set: a session is
 *    created, `get-session` returns that account, and sign-out ends it. The
 *    credentials are only ever sent to the production origin over https.
 *
 * Usage:
 *   node scripts/ci/auth-smoke.mjs [--base-url=https://besidka.com]
 *
 * Env:
 *   AUTH_SMOKE_BASE_URL   host to check (default https://besidka.com)
 *   AUTH_SMOKE_EMAIL      synthetic account email (optional)
 *   AUTH_SMOKE_PASSWORD   synthetic account password (optional)
 *   AUTH_SMOKE_TOKEN      sent as `x-besidka-auth-smoke` (optional)
 *   AUTH_SMOKE_REQUIRE_SIGN_IN  `true` fails the run when the account is
 *                         not configured instead of skipping that check
 *   GITHUB_STEP_SUMMARY   summary file, when present
 *
 * Exit code 1 when any check fails. Never prints secrets or the email.
 */

/* eslint-disable no-console */

import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEFAULT_BASE_URL = 'https://besidka.com'
export const SMOKE_TOKEN_HEADER = 'x-besidka-auth-smoke'
const REQUEST_TIMEOUT_MS = 15_000

export const SOCIAL_PROVIDERS = {
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
  github: 'https://github.com/login/oauth/authorize',
}

const METADATA_PATHS = [
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration',
]

const REQUIRED_METADATA_FIELDS = [
  'issuer',
  'authorization_endpoint',
  'token_endpoint',
]

const METADATA_URL_FIELDS = [
  'issuer',
  'authorization_endpoint',
  'token_endpoint',
  'jwks_uri',
  'registration_endpoint',
  'userinfo_endpoint',
  'revocation_endpoint',
  'introspection_endpoint',
  'end_session_endpoint',
]

const PKCE_CHALLENGE_PATTERN = /^[\w-]{43}$/
const STATE_PATTERN = /^[\w-]{16,}$/

/**
 * Returns the problems with a social sign-in start answer, an empty list when
 * the provider URL is the one the provider expects.
 */
export function checkSocialStart(provider, baseUrl, payload) {
  const problems = []
  const expectedAuthorizeUrl = SOCIAL_PROVIDERS[provider]
  let url

  try {
    url = new URL(payload?.url)
  } catch {
    return [`${provider}: sign-in start returned no provider URL`]
  }

  const params = url.searchParams
  const expectedRedirectUri = `${baseUrl}/api/auth/callback/${provider}`

  if (`${url.origin}${url.pathname}` !== expectedAuthorizeUrl) {
    problems.push(`${provider}: provider URL is ${url.origin}${url.pathname}`)
  }

  if (!params.get('client_id')) {
    problems.push(`${provider}: client_id is missing`)
  }

  if (params.get('response_type') !== 'code') {
    problems.push(`${provider}: response_type is ${params.get('response_type')}`)
  }

  if (params.get('redirect_uri') !== expectedRedirectUri) {
    problems.push(
      `${provider}: redirect_uri is ${params.get('redirect_uri')}, `
      + `expected ${expectedRedirectUri}`,
    )
  }

  if (!STATE_PATTERN.test(params.get('state') ?? '')) {
    problems.push(`${provider}: state is missing or too short`)
  }

  if (params.get('code_challenge_method') !== 'S256') {
    problems.push(`${provider}: code_challenge_method is not S256`)
  }

  if (!PKCE_CHALLENGE_PATTERN.test(params.get('code_challenge') ?? '')) {
    problems.push(`${provider}: code_challenge is missing or malformed`)
  }

  return problems
}

/**
 * Returns the problems with the answer to a callback that carries a made-up
 * `state`: it must redirect to the error page on the checked https origin.
 */
export function checkCallbackRedirect(baseUrl, status, location) {
  if (status !== 302 && status !== 303) {
    return [`answered ${status}, expected a redirect`]
  }

  let url

  try {
    url = new URL(location ?? '', baseUrl)
  } catch {
    return [`redirect ${location} is not a URL`]
  }

  const problems = []

  if (url.origin !== new URL(baseUrl).origin) {
    problems.push(`redirects to ${location}, expected ${baseUrl}/…`)
  }

  if (!url.searchParams.get('error')) {
    problems.push('a made-up state did not fail')
  }

  return problems
}

/**
 * Returns the problems with an OAuth metadata document: every URL it lists
 * must be https on the checked origin.
 */
export function checkMetadataUrls(baseUrl, metadata) {
  const problems = []

  if (!metadata || typeof metadata !== 'object') {
    return ['not a JSON object']
  }

  const baseOrigin = new URL(baseUrl).origin

  for (const field of METADATA_URL_FIELDS) {
    const value = metadata[field]

    if (value === undefined) {
      if (REQUIRED_METADATA_FIELDS.includes(field)) {
        problems.push(`${field} is missing`)
      }

      continue
    }

    if (typeof value !== 'string' || readOrigin(value) !== baseOrigin) {
      problems.push(`${field} is ${value}, expected ${baseUrl}/…`)
    }
  }

  return problems
}

function readOrigin(value) {
  try {
    return new URL(value).origin
  } catch {
    return null
  }
}

export function readCookieHeader(response) {
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : []

  return cookies
    .map(cookie => cookie.split(';')[0])
    .filter(Boolean)
    .join('; ')
}

async function request(baseUrl, path, init = {}) {
  return fetch(`${baseUrl}${path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...init,
    headers: {
      'origin': baseUrl,
      'user-agent': 'besidka-auth-smoke',
      ...init.headers,
    },
  })
}

async function readJson(response) {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function runSocialStart(baseUrl, provider) {
  const response = await request(baseUrl, '/api/auth/sign-in/social', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      provider,
      callbackURL: '/chats/new',
      disableRedirect: true,
    }),
  })

  if (response.status !== 200) {
    return [`${provider}: sign-in start answered ${response.status}`]
  }

  return checkSocialStart(provider, baseUrl, await readJson(response))
}

async function runCallbackRedirect(baseUrl, provider) {
  const query = new URLSearchParams({
    state: 'auth-smoke-made-up-state',
    code: 'auth-smoke-made-up-code',
  })
  const response = await request(
    baseUrl,
    `/api/auth/callback/${provider}?${query.toString()}`,
  )

  return checkCallbackRedirect(
    baseUrl,
    response.status,
    response.headers.get('location'),
  )
}

async function runMetadata(baseUrl, path) {
  const response = await request(baseUrl, path)

  if (response.status !== 200) {
    return [`answered ${response.status}`]
  }

  return checkMetadataUrls(baseUrl, await readJson(response))
}

async function runEmailSignIn(baseUrl, account) {
  const headers = { 'content-type': 'application/json' }

  if (account.token) {
    headers[SMOKE_TOKEN_HEADER] = account.token
  }

  const signIn = await request(baseUrl, '/api/auth/sign-in/email', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: account.email,
      password: account.password,
      rememberMe: false,
    }),
  })

  if (signIn.status !== 200) {
    const body = await readJson(signIn)

    return [
      `email sign-in answered ${signIn.status}`
      + (body?.code ? ` (${body.code})` : ''),
    ]
  }

  const cookie = readCookieHeader(signIn)

  if (!cookie) {
    return ['email sign-in set no session cookie']
  }

  const session = await request(baseUrl, '/api/auth/get-session', {
    headers: { cookie },
  })
  const sessionBody = await readJson(session)
  const problems = []

  const sessionEmail = String(sessionBody?.user?.email ?? '').toLowerCase()

  if (session.status !== 200 || sessionEmail !== account.email.toLowerCase()) {
    problems.push(
      `get-session after sign-in answered ${session.status} without the `
      + 'smoke account',
    )
  }

  const signOut = await request(baseUrl, '/api/auth/sign-out', {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: '{}',
  })

  if (signOut.status !== 200) {
    problems.push(`sign-out answered ${signOut.status}`)
  }

  return problems
}

function readOption(argv, name) {
  const prefix = `--${name}=`
  const match = argv.find(argument => argument.startsWith(prefix))

  return match ? match.slice(prefix.length) : undefined
}

function isCredentialHost(baseUrl) {
  return readOrigin(baseUrl) === new URL(DEFAULT_BASE_URL).origin
}

export async function runAuthSmoke({ baseUrl, account, requireSignIn }) {
  const results = []

  async function check(name, run) {
    try {
      results.push({ name, problems: await run() })
    } catch (exception) {
      results.push({
        name,
        problems: [exception instanceof Error
          ? exception.message
          : String(exception)],
      })
    }
  }

  for (const provider of Object.keys(SOCIAL_PROVIDERS)) {
    await check(`${provider} sign-in start`, () => {
      return runSocialStart(baseUrl, provider)
    })
  }

  for (const provider of Object.keys(SOCIAL_PROVIDERS)) {
    await check(`${provider} callback redirect`, () => {
      return runCallbackRedirect(baseUrl, provider)
    })
  }

  for (const path of METADATA_PATHS) {
    await check(`OAuth metadata ${path}`, () => runMetadata(baseUrl, path))
  }

  if (account.email && account.password && !isCredentialHost(baseUrl)) {
    results.push({
      name: 'email and password sign-in',
      skipped: `credentials are only sent to ${DEFAULT_BASE_URL}`,
    })
  } else if (account.email && account.password) {
    await check('email and password sign-in', () => {
      return runEmailSignIn(baseUrl, account)
    })
  } else if (requireSignIn) {
    results.push({
      name: 'email and password sign-in',
      problems: ['AUTH_SMOKE_EMAIL or AUTH_SMOKE_PASSWORD is not set'],
    })
  } else {
    results.push({
      name: 'email and password sign-in',
      skipped: 'the smoke account secrets are not set',
    })
  }

  return results
}

function writeSummary(baseUrl, results) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY

  if (!summaryPath) {
    return
  }

  const lines = [
    `## Auth smoke: ${baseUrl}`,
    '',
    '| Check | Result |',
    '|---|---|',
    ...results.map((result) => {
      if (result.skipped) {
        return `| ${result.name} | skipped (${result.skipped}) |`
      }

      return result.problems.length
        ? `| ${result.name} | ❌ ${result.problems.join('; ')} |`
        : `| ${result.name} | ✅ |`
    }),
    '',
  ]

  appendFileSync(summaryPath, `${lines.join('\n')}\n`)
}

async function main() {
  const baseUrl = (
    readOption(process.argv, 'base-url')
    ?? process.env.AUTH_SMOKE_BASE_URL
    ?? DEFAULT_BASE_URL
  ).replace(/\/$/, '')
  const results = await runAuthSmoke({
    baseUrl,
    requireSignIn: process.env.AUTH_SMOKE_REQUIRE_SIGN_IN === 'true',
    account: {
      email: process.env.AUTH_SMOKE_EMAIL,
      password: process.env.AUTH_SMOKE_PASSWORD,
      token: process.env.AUTH_SMOKE_TOKEN,
    },
  })
  let failed = false

  for (const result of results) {
    if (result.skipped) {
      console.log(`::warning::${result.name}: skipped, ${result.skipped}`)
      continue
    }

    if (!result.problems.length) {
      console.log(`ok   ${result.name}`)
      continue
    }

    failed = true

    for (const problem of result.problems) {
      console.log(`::error::${result.name}: ${problem}`)
    }
  }

  writeSummary(baseUrl, results)

  if (failed) {
    process.exitCode = 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main()
}
