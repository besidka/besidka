const AUTH_CALLBACK_PATH_PATTERN
  = /\/api\/auth\/(?:sso\/)?callback\/([a-z0-9-]+)(?:\/oauth-proxy)?\/?$/i
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const MAX_LOG_MESSAGE_LENGTH = 240
const MAX_LOG_FIELD_LENGTH = 200
const MAX_LOG_ENTRIES_PER_REQUEST = 5
const PROVIDER_ERROR_FIELDS = [
  'error',
  'error_description',
  'status',
  'statusText',
  'code',
] as const

export interface AuthCallbackOutcome {
  provider: string
  outcome: 'success' | 'error'
  errorCode?: string
  redirectScheme?: string
}

export interface BetterAuthLogEntry {
  level: string
  message: string
  providerError?: Record<string, string | number>
  errorMessage?: string
}

function redactAndTruncate(value: string, maxLength: number): string {
  return value.replace(EMAIL_PATTERN, '<email>').slice(0, maxLength)
}

function pickProviderErrorFields(
  value: unknown,
): Record<string, string | number> | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const fields: Record<string, string | number> = {}

  for (const field of PROVIDER_ERROR_FIELDS) {
    const fieldValue = (value as Record<string, unknown>)[field]

    if (typeof fieldValue === 'number') {
      fields[field] = fieldValue
    } else if (typeof fieldValue === 'string' && fieldValue) {
      fields[field] = redactAndTruncate(fieldValue, MAX_LOG_FIELD_LENGTH)
    }
  }

  return Object.keys(fields).length ? fields : undefined
}

/**
 * Reduces a Better Auth log call to fields that are safe to keep: the message
 * with emails redacted, and only the OAuth error fields of its arguments
 * (`error`, `error_description`, status, code). Arguments can carry user
 * records or tokens, so nothing else from them is kept.
 */
export function sanitizeBetterAuthLog(
  level: string,
  message: unknown,
  args: unknown[],
): BetterAuthLogEntry {
  const entry: BetterAuthLogEntry = {
    level,
    message: redactAndTruncate(String(message ?? ''), MAX_LOG_MESSAGE_LENGTH),
  }

  for (const argument of args) {
    if (argument instanceof Error && !entry.errorMessage) {
      entry.errorMessage = redactAndTruncate(
        argument.message,
        MAX_LOG_FIELD_LENGTH,
      )
    }

    const providerError = pickProviderErrorFields(argument)

    if (providerError && !entry.providerError) {
      entry.providerError = providerError
    }
  }

  return entry
}

function readCallbackOutcome(
  requestUrl: string,
  response: Response,
): AuthCallbackOutcome | null {
  const pathname = new URL(requestUrl).pathname
  const providerMatch = pathname.match(AUTH_CALLBACK_PATH_PATTERN)

  if (!providerMatch?.[1]) {
    return null
  }

  const provider = providerMatch[1].toLowerCase()
  const location = response.headers.get('location')

  if (!location) {
    return { provider, outcome: 'error', errorCode: `status_${response.status}` }
  }

  const redirectUrl = new URL(location, requestUrl)
  const errorCode = redirectUrl.searchParams.get('error')
  const redirectScheme = redirectUrl.protocol.replace(':', '')

  if (errorCode) {
    return {
      provider,
      outcome: 'error',
      errorCode: redactAndTruncate(errorCode, MAX_LOG_FIELD_LENGTH),
      redirectScheme,
    }
  }

  return { provider, outcome: 'success', redirectScheme }
}

/**
 * Describes how an OAuth callback ended from the redirect Better Auth sent:
 * an `error` query parameter means it failed, anything else is a sign-in.
 * Returns null for requests that are not provider callbacks, and for a
 * response it cannot read, so logging never breaks a sign-in.
 */
export function describeAuthCallbackOutcome(
  requestUrl: string,
  response: Response,
): AuthCallbackOutcome | null {
  try {
    return readCallbackOutcome(requestUrl, response)
  } catch {
    return null
  }
}

interface AttributeLogger {
  set: (data: Record<string, unknown>) => void
}

const entriesByRequestLogger = new WeakMap<object, BetterAuthLogEntry[]>()

/**
 * Adds a Better Auth log entry to the request's wide event, keeping the
 * first few of the request instead of letting a later one overwrite an
 * earlier one.
 */
export function appendBetterAuthLog(
  requestLogger: AttributeLogger,
  entry: BetterAuthLogEntry,
): void {
  const entries = entriesByRequestLogger.get(requestLogger) ?? []

  if (entries.length >= MAX_LOG_ENTRIES_PER_REQUEST) {
    return
  }

  entries.push(entry)
  entriesByRequestLogger.set(requestLogger, entries)
  requestLogger.set({ attributes: { betterAuth: [...entries] } })
}
