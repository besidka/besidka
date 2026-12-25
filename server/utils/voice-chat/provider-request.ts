import { z } from 'zod'

const PROVIDER_ERROR_TOKEN = /^[\w.-]{1,64}$/

/** Google names its spending cap only in the text of a common 429. */
const SPENDING_CAP_TEXT = /\bspend(ing)? cap\b/i

export const SPENDING_CAP_REASON = 'spending_cap_reached'

/** xAI answers 400 for a wrong key and names the cause only in a sentence. */
const REFUSED_KEY_TEXT = /\b(incorrect|invalid) api key\b/i

const NO_CREDIT_TEXT = /\bcredits\b/i

export const REFUSED_KEY_REASON = 'invalid_api_key'

export const NO_CREDIT_REASON = 'insufficient_quota'

const flatErrorSchema = z.object({ error: z.string() })

const providerErrorSchema = z.object({
  error: z.object({
    code: z.unknown(),
    type: z.unknown(),
    status: z.unknown(),
    details: z.array(z.object({ reason: z.unknown() }).partial()),
    message: z.unknown(),
  }).partial(),
})

/**
 * A failed call to the voice provider. `reason` is the provider's own error
 * code, never its message text, which can echo input.
 */
export class VoiceChatProviderError extends Error {
  constructor(
    readonly status: number | null,
    readonly reason: string | null,
  ) {
    super('The voice provider refused the request')
    this.name = 'VoiceChatProviderError'
  }
}

/** The text itself never leaves this function: it repeats a part of the key. */
function readFlatErrorReason(text: string): string | null {
  if (REFUSED_KEY_TEXT.test(text)) {
    return REFUSED_KEY_REASON
  }

  return NO_CREDIT_TEXT.test(text) ? NO_CREDIT_REASON : null
}

/**
 * Google wraps some errors in an array and hides the cause in `details`. xAI
 * sends `error` as a sentence.
 */
function readErrorReason(body: unknown): string | null {
  const flat = flatErrorSchema.safeParse(body)

  if (flat.success) {
    return readFlatErrorReason(flat.data.error)
  }

  const parsed = providerErrorSchema.safeParse(
    Array.isArray(body) ? body[0] : body,
  )

  if (!parsed.success) {
    return null
  }

  const { code, type, status, details, message } = parsed.data.error

  if (typeof message === 'string' && SPENDING_CAP_TEXT.test(message)) {
    return SPENDING_CAP_REASON
  }

  const candidates = [
    ...(details ?? []).map(detail => detail.reason),
    code,
    type,
    status,
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && PROVIDER_ERROR_TOKEN.test(candidate)) {
      return candidate
    }
  }

  return null
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/**
 * Sends one JSON request to a voice provider and checks the shape of the
 * answer. Throws `VoiceChatProviderError` for a refusal or another shape.
 */
export async function requestVoiceProvider<Answer>(input: {
  url: string
  headers: Record<string, string>
  body: unknown
  schema: z.ZodType<Answer>
  signal: AbortSignal
}): Promise<Answer> {
  const response = await fetch(input.url, {
    method: 'POST',
    headers: { ...input.headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(input.body),
    signal: input.signal,
  })
  const body = await readJson(response)

  if (!response.ok) {
    throw new VoiceChatProviderError(response.status, readErrorReason(body))
  }

  const answer = input.schema.safeParse(body)

  if (!answer.success) {
    throw new VoiceChatProviderError(response.status, 'unexpected-response')
  }

  return answer.data
}
