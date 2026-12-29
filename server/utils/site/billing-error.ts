/**
 * Whether a provider refused a request because of the balance or a limit of
 * the account behind the key (BES-802). A free offer on such a key stops,
 * because every next request would fail too. A limit of requests per minute
 * or per day passes by itself, and a refused key is another problem, so none
 * of them counts.
 *
 * An error can repeat the words of a person or the name of a tool. So only the
 * code of the provider and the start of its message count, never the rest of
 * the body, or one person could stop an offer for everybody.
 */

const PAYMENT_REQUIRED = 402

/** The statuses that these providers use for it when it is not a 402. */
const BILLING_STATUSES = [400, 403, 429]

const BILLING_CODES = [
  // OpenAI
  'insufficient_quota',
  'billing_hard_limit_reached',
  // Moonshot
  'exceeded_current_quota_error',
  // Qwen
  'arrearage',
]

/** No quote may stand before the words, because it can hold a foreign text. */
const BILLING_MESSAGE_PATTERN = new RegExp(`^(?:${[
  // Anthropic
  'your credit balance is too low',
  'you have reached your specified api usage limits',
  // OpenAI
  'you exceeded your current quota, please check your plan and billing '
  + 'details\\. for more information on this error, read the docs: '
  + 'https://platform\\.openai\\.com',
  // Google
  'your [^\'"`]{0,100}exceeded its (?:monthly )?spending cap',
  'your prepayment credits are depleted',
  // xAI
  'your [^\'"`]{0,100}(?:used all available credits'
  + '|reached its monthly spending limit)',
  // DeepSeek
  'insufficient balance',
  // Qwen
  'access denied, please make sure your account is in good standing',
].join('|')})`, 'i')

/** A limit that the owner set at OpenRouter for the key or its workspace. */
const SPENT_BUDGET_SOURCES = [
  'openrouter_key_limit',
  'openrouter_guardrail_budget',
  'openrouter_workspace_budget',
]

/** Too much runs at the same moment. This 402 passes by itself. */
const IN_FLIGHT_SOURCE = 'openrouter_in_flight_budget'

const MAX_CAUSES = 4

interface ProviderError {
  codes: unknown[]
  message: unknown
  limitSource: unknown
}

function readField(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined
}

function parseBody(body: unknown): unknown {
  try {
    const parsed: unknown = JSON.parse(String(body))

    return Array.isArray(parsed) ? parsed[0] : parsed
  } catch {
    return undefined
  }
}

/** The error is an object at most providers and only its text at xAI. */
function readProviderError(responseBody: unknown): ProviderError {
  const body = parseBody(responseBody)
  const error = readField(body, 'error') ?? body

  return {
    codes: [
      readField(body, 'code'),
      readField(error, 'code'),
      readField(error, 'type'),
    ],
    message: typeof error === 'string' ? error : readField(error, 'message'),
    limitSource: readField(readField(error, 'metadata'), 'limit_source'),
  }
}

function isBillingResponse(status: number, responseBody: unknown): boolean {
  const { codes, limitSource, message } = readProviderError(responseBody)

  if (status === PAYMENT_REQUIRED) {
    return limitSource !== IN_FLIGHT_SOURCE
  }

  return BILLING_STATUSES.includes(status) && (
    SPENT_BUDGET_SOURCES.some(source => source === limitSource)
    || codes.some((code) => {
      return typeof code === 'string'
        && BILLING_CODES.includes(code.toLowerCase())
    })
    || (typeof message === 'string'
      && BILLING_MESSAGE_PATTERN.test(message.trim()))
  )
}

export function isBillingError(exception: unknown): boolean {
  let current = exception

  for (let depth = 0; depth < MAX_CAUSES && current; depth += 1) {
    const status = readField(current, 'statusCode')

    if (
      typeof status === 'number'
      && isBillingResponse(status, readField(current, 'responseBody'))
    ) {
      return true
    }

    current = readField(current, 'lastError') ?? readField(current, 'cause')
  }

  return false
}
