const TEXT_END = String.raw`\s"'<>`
const SLASH = '(?:\\/|%(?:25)*2f)'
const EQUALS = '(?:=|%(?:25)*3d)'
const CREDENTIAL_PARAMS = [
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'id_token_hint',
  'login_hint',
  'code',
  'code_challenge',
  'state',
  'nonce',
  'sig',
  'oauth_query',
  'google-drive-pick',
].join('|')
const AUTH_QUERY_PATTERN = new RegExp(
  String.raw`(\/api\/auth\/[^?#${TEXT_END}]*)\?[^${TEXT_END}]*`,
  'gi',
)
const RESET_TOKEN_PATH_PATTERN = new RegExp(
  `(${SLASH}api${SLASH}auth${SLASH}reset-password${SLASH})`
  + `(?:(?!%(?:25)*(?:23|26|2f|3f))[^/?#&${TEXT_END}])+`,
  'gi',
)
/**
 * A parameter in a plain query. It can also follow `=`: a query passed whole
 * as a value (`oauth_query=sig=...`) keeps its own first `=` readable.
 */
const CREDENTIAL_PARAM_PATTERN = new RegExp(
  `([?&=](?:${CREDENTIAL_PARAMS})${EQUALS})[^&#${TEXT_END}]*`,
  'gi',
)
/**
 * A parameter in a percent-encoded query. The value ends at an `&` encoded as
 * many times as the separator in front of the name, so an `&` that belongs to
 * the value itself, which is encoded once more, does not end it early.
 */
const ENCODED_CREDENTIAL_PARAM_PATTERN = new RegExp(
  `(%((?:25)*)(?:3f|26|3d)(?:${CREDENTIAL_PARAMS})${EQUALS})`
  + `(?:(?!%\\2(?:26))[^&#${TEXT_END}])*`,
  'gi',
)
const URL_MARKER = /[?&]|%(?:25)*(?:2f|3f|26)|\/api\/auth\//i
const REDACTION_MAX_DEPTH = 8

/**
 * Removes sign-in credentials from every URL in a string. A Better Auth URL
 * (`/api/auth/**`) loses its whole query, and a password reset link also the
 * token in its path. On every other URL (the consent page,
 * `/new-password?token=`, a link in `next=`, also percent-encoded) only the
 * values of credential parameters are replaced, so campaign tags stay
 * readable.
 */
export function redactAuthCredentials(value: string): string {
  if (!URL_MARKER.test(value)) {
    return value
  }

  return value
    .replace(RESET_TOKEN_PATH_PATTERN, '$1[token]')
    .replace(AUTH_QUERY_PATTERN, '$1')
    .replace(CREDENTIAL_PARAM_PATTERN, '$1redacted')
    .replace(ENCODED_CREDENTIAL_PARAM_PATTERN, '$1redacted')
}

/**
 * Walks a wide event (plain objects and arrays, bounded depth) and redacts
 * sign-in credentials in every string, because an error message, its stack
 * and an event ingested from the browser can carry a request URL too.
 */
export function redactEventAuthCredentials(
  value: unknown,
  depth = 0,
): unknown {
  if (typeof value === 'string') {
    return redactAuthCredentials(value)
  }

  if (depth >= REDACTION_MAX_DEPTH || !value || typeof value !== 'object') {
    return value
  }

  const record = value as Record<string, unknown>

  for (const key of Object.keys(record)) {
    const current = record[key]
    const redacted = redactEventAuthCredentials(current, depth + 1)

    if (redacted !== current) {
      try {
        record[key] = redacted
      } catch {
        continue
      }
    }
  }

  return value
}
