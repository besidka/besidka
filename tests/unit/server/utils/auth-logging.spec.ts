import { describe, expect, it } from 'vitest'
import {
  describeAuthCallbackOutcome,
  sanitizeBetterAuthLog,
} from '../../../../server/utils/auth-logging'

function redirectTo(location: string): Response {
  return new Response(null, { status: 302, headers: { location } })
}

describe('describeAuthCallbackOutcome', () => {
  it('returns null for requests that are not provider callbacks', () => {
    expect(describeAuthCallbackOutcome(
      'https://besidka.com/api/auth/get-session',
      new Response(null),
    )).toBeNull()
  })

  it('reports the Better Auth error code of a failed callback', () => {
    expect(describeAuthCallbackOutcome(
      'https://besidka.com/api/auth/callback/google?code=abc&state=xyz',
      redirectTo('https://besidka.com/api/auth/error?error=invalid_code'),
    )).toEqual({
      provider: 'google',
      outcome: 'error',
      errorCode: 'invalid_code',
      redirectScheme: 'https',
    })
  })

  it('reports a sign-in when the redirect carries no error', () => {
    expect(describeAuthCallbackOutcome(
      'https://besidka.com/api/auth/callback/github?code=abc&state=xyz',
      redirectTo('/chats/new'),
    )).toEqual({
      provider: 'github',
      outcome: 'success',
      redirectScheme: 'https',
    })
  })

  it('counts an OAuth proxy callback under its provider', () => {
    expect(describeAuthCallbackOutcome(
      'https://besidka.com/api/auth/callback/google/oauth-proxy?callbackURL=%2F',
      redirectTo('http://besidka.com/api/auth/error?error=state_mismatch'),
    )).toMatchObject({
      provider: 'google',
      outcome: 'error',
      errorCode: 'state_mismatch',
      redirectScheme: 'http',
    })
  })

  it('treats a callback answered without a redirect as an error', () => {
    expect(describeAuthCallbackOutcome(
      'https://besidka.com/api/auth/callback/google',
      new Response(null, { status: 500 }),
    )).toEqual({
      provider: 'google',
      outcome: 'error',
      errorCode: 'status_500',
    })
  })
})

describe('sanitizeBetterAuthLog', () => {
  it('keeps only the OAuth error fields of a provider error', () => {
    expect(sanitizeBetterAuthLog(
      'error',
      'Failed to validate authorization code',
      [{
        error: 'redirect_uri_mismatch',
        error_description: 'Bad Request',
        status: 400,
        statusText: 'Bad Request',
        accessToken: 'never-logged',
      }],
    )).toEqual({
      level: 'error',
      message: 'Failed to validate authorization code',
      providerError: {
        error: 'redirect_uri_mismatch',
        error_description: 'Bad Request',
        status: 400,
        statusText: 'Bad Request',
      },
    })
  })

  it('redacts emails and drops arguments without error fields', () => {
    expect(sanitizeBetterAuthLog(
      'warn',
      'No account for person@example.com',
      [{ email: 'person@example.com', name: 'Person' }],
    )).toEqual({
      level: 'warn',
      message: 'No account for <email>',
    })
  })

  it('truncates long messages', () => {
    const entry = sanitizeBetterAuthLog('error', 'x'.repeat(1000), [])

    expect(entry.message).toHaveLength(240)
  })
})
