/**
 * Whether a provider refused a request because of the balance or a limit of
 * the account behind the key (BES-802). A free offer on such a key stops,
 * because every next request would fail too. A limit of requests per minute
 * or per day passes by itself, and a refused key is another problem, so none
 * of them counts.
 */

const PAYMENT_REQUIRED = 402

/** The statuses that these providers use for it when it is not a 402. */
const BILLING_STATUSES = [400, 403, 429]

const BILLING_PATTERN = new RegExp([
  // Anthropic
  'credit balance is too low',
  'reached your specified api usage limits',
  // OpenAI
  'insufficient_quota',
  'exceeded your current quota, please check your plan and billing details\\. '
  + 'for more information on this error, read the docs: '
  + 'https://platform\\.openai\\.com',
  'billing_hard_limit_reached',
  // Google
  'exceeded its (?:monthly )?spending cap',
  'prepayment credits are depleted',
  // xAI
  'used all available credits',
  'reached its monthly spending limit',
  // DeepSeek and Moonshot
  'insufficient balance',
  'exceeded_current_quota_error',
  // Qwen
  'arrearage',
  'overdue[- ]payment',
].join('|'), 'i')

const MAX_CAUSES = 4

function readField(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined
}

export function isBillingError(exception: unknown): boolean {
  let current = exception

  for (let depth = 0; depth < MAX_CAUSES && current; depth += 1) {
    const status = readField(current, 'statusCode')

    if (status === PAYMENT_REQUIRED) {
      return true
    }

    if (typeof status === 'number' && BILLING_STATUSES.includes(status)) {
      const message = readField(current, 'message')
      const body = readField(current, 'responseBody')

      if (BILLING_PATTERN.test(`${message ?? ''}\n${body ?? ''}`)) {
        return true
      }
    }

    current = readField(current, 'lastError') ?? readField(current, 'cause')
  }

  return false
}
