export type KeyCheckStatus = 'valid' | 'rejected' | 'unknown'

export type KeyCheckReason = 'rejected' | 'forbidden'

export interface KeyCheckResult {
  status: KeyCheckStatus
  reason?: KeyCheckReason
}

export type KeyCheckProviderId
  = | 'anthropic'
    | 'google'
    | 'openai'
    | 'xai'
    | 'deepseek'
    | 'moonshotai'
    | 'qwen'
    | 'openrouter'

interface KeyCheckRequest {
  url: string
  headers: (apiKey: string) => Record<string, string>
  invalidKeyBody?: RegExp
}

const GOOGLE_INVALID_KEY_PATTERN = /API_KEY_INVALID|API key not valid/

const XAI_INVALID_KEY_PATTERN = /Incorrect API key provided/i

const KEY_CHECK_TIMEOUT_MS = 8000

function bearer(apiKey: string): Record<string, string> {
  return { authorization: `Bearer ${apiKey}` }
}

/**
 * One free, read-only request per provider that answers 401 or 403 for a key
 * the provider does not accept: a model list, or OpenRouter's key info. None
 * of them spends tokens. Gateways whose model list is public (Vercel AI
 * Gateway) or that need more than a key (Cloudflare AI Gateway) are left out,
 * so their keys are never checked.
 */
const KEY_CHECK_REQUESTS: Record<KeyCheckProviderId, KeyCheckRequest> = {
  anthropic: {
    url: 'https://api.anthropic.com/v1/models?limit=1',
    headers: (apiKey) => {
      return { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
    },
  },
  google: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
    headers: (apiKey) => {
      return { 'x-goog-api-key': apiKey }
    },
    invalidKeyBody: GOOGLE_INVALID_KEY_PATTERN,
  },
  openai: {
    url: 'https://api.openai.com/v1/models',
    headers: bearer,
  },
  xai: {
    url: 'https://api.x.ai/v1/models',
    headers: bearer,
    invalidKeyBody: XAI_INVALID_KEY_PATTERN,
  },
  deepseek: {
    url: 'https://api.deepseek.com/models',
    headers: bearer,
  },
  moonshotai: {
    url: 'https://api.moonshot.ai/v1/models',
    headers: bearer,
  },
  qwen: {
    url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
    headers: bearer,
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/key',
    headers: bearer,
  },
}

export function isKeyCheckSupported(
  keyProviderId: string,
): keyProviderId is KeyCheckProviderId {
  return Object.hasOwn(KEY_CHECK_REQUESTS, keyProviderId)
}

/**
 * Asks the provider whether it accepts `apiKey`. Only a 401 or 403 (and
 * a 400 whose body says the key is invalid, as Google and xAI answer) counts
 * as rejected; any other answer, a
 * timeout or a network error is `unknown`, so a provider outage never tells
 * a user their good key is wrong.
 */
export async function checkProviderKey(
  keyProviderId: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<KeyCheckResult> {
  if (!isKeyCheckSupported(keyProviderId)) {
    return { status: 'unknown' }
  }

  const request = KEY_CHECK_REQUESTS[keyProviderId]

  try {
    const response = await fetcher(request.url, {
      method: 'GET',
      headers: request.headers(apiKey),
      signal: AbortSignal.timeout(KEY_CHECK_TIMEOUT_MS),
    })

    if (response.status === 401) {
      return { status: 'rejected', reason: 'rejected' }
    }

    if (response.status === 403) {
      return { status: 'rejected', reason: 'forbidden' }
    }

    if (response.ok) {
      return { status: 'valid' }
    }

    if (response.status === 400 && request.invalidKeyBody) {
      const body = await response.text()

      if (request.invalidKeyBody.test(body)) {
        return { status: 'rejected', reason: 'rejected' }
      }
    }

    return { status: 'unknown' }
  } catch {
    return { status: 'unknown' }
  }
}
