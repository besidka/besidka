import { GatewayError } from '@ai-sdk/gateway'
import { APICallError } from '@ai-sdk/provider'

/**
 * The SDK of Vercel AI Gateway wraps every refusal in its own error. The cause
 * inside holds the status and the reason, like the error of any other route.
 */
export function unwrapGatewayError(exception: unknown): unknown {
  return GatewayError.isInstance(exception)
    && APICallError.isInstance(exception.cause)
    ? exception.cause
    : exception
}

export function readErrorCode(exception: unknown): string {
  if (APICallError.isInstance(exception)) {
    return exception.statusCode ? `provider-${exception.statusCode}` : 'provider'
  }

  if (exception instanceof Error && exception.name === 'TimeoutError') {
    return 'provider-timeout'
  }

  return 'provider-error'
}

const PROVIDER_ERROR_TOKEN = /^[\w.-]{1,64}$/

/**
 * A fixed, content-free reason for a provider failure, read from the
 * provider's error type and code (never its message text, which can echo
 * input). `missing-scope` is OpenAI's restricted key without audio access.
 */
export function readProviderReason(exception: unknown): string | null {
  if (!APICallError.isInstance(exception)) {
    return null
  }

  const body = exception.responseBody ?? ''

  if (/missing scopes?|insufficient permissions/i.test(body)) {
    return 'missing-scope'
  }

  const data = exception.data as {
    error?: { code?: unknown, type?: unknown, status?: unknown }
    errors?: { code?: unknown }[]
    code?: unknown
  } | undefined
  const cloudflareCode = Array.isArray(data?.errors)
    ? data.errors[0]?.code
    : undefined

  if (typeof cloudflareCode === 'number' && Number.isInteger(cloudflareCode)) {
    return `cloudflare-${cloudflareCode}`
  }

  const candidates = [
    data?.error?.code,
    data?.error?.type,
    data?.error?.status,
    data?.code,
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isInteger(candidate)) {
      return String(candidate)
    }

    if (typeof candidate === 'string' && PROVIDER_ERROR_TOKEN.test(candidate)) {
      return candidate
    }
  }

  return null
}

/**
 * Cloudflare answers 2044 when a partner model needs a provider key stored
 * in the AI Gateway ("Require provider credentials" is on) and none is.
 */
export const CLOUDFLARE_MISSING_PROVIDER_KEY = 'cloudflare-2044'

const EXPIRED_KEY_REASONS = new Set([
  'expired_secret_key',
  'expired_api_key',
])

export function isExpiredKeyReason(reason: string | null): boolean {
  return !!reason && EXPIRED_KEY_REASONS.has(reason)
}

/** Google and xAI answer 400 for a key that they do not know. */
const REFUSED_KEY_TEXT = /API_KEY_INVALID|\b(incorrect|invalid) api key\b/i

export function isRefusedKey(exception: unknown): boolean {
  if (!APICallError.isInstance(exception)) {
    return false
  }

  const { statusCode, responseBody } = exception

  return statusCode === 401
    || statusCode === 403
    || (statusCode === 400 && REFUSED_KEY_TEXT.test(responseBody ?? ''))
}
