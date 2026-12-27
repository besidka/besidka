import { createError } from 'evlog'
import {
  NO_CREDIT_REASON,
  REFUSED_KEY_REASON,
  SPENDING_CAP_REASON,
  VoiceChatProviderError,
} from '~~/server/utils/voice-chat/provider-request'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import { createKeyError } from '~~/server/utils/keys/owner-copy'

const EXPIRED_KEY_REASONS = new Set(['expired_secret_key', 'expired_api_key'])

/** Google and xAI answer 400 for a key that they do not know. */
const REFUSED_KEY_REASONS = new Set(['API_KEY_INVALID', REFUSED_KEY_REASON])

export const NO_CREDIT_REASONS = new Set([
  NO_CREDIT_REASON,
  'billing_hard_limit_reached',
  /** Alibaba (Qwen) answers 400 with it for an account without a balance. */
  'Arrearage',
])

/**
 * The provider refused the account of the user, and only the user can fix
 * that: a 4xx, so it never counts as a server error of Besidka. The apps read
 * the code. They act on 401, 403, 409, 422 and 429 of our own routes, so
 * those statuses are not used here. See `docs/chats/voice-input.md`.
 */
export const PROVIDER_PAYMENT_STATUS = 402
export const PROVIDER_REFUSAL_STATUS = 424

export function readVoiceChatErrorCode(exception: unknown): string {
  if (exception instanceof VoiceChatProviderError) {
    return `provider-${exception.status}`
  }

  return exception instanceof Error && exception.name === 'TimeoutError'
    ? 'provider-timeout'
    : 'provider-unreachable'
}

/** What the user can do about a voice session that did not start. */
export function createVoiceChatStartError(
  exception: unknown,
  providerName: string,
  keyOwner: KeyOwnerType = 'user',
) {
  if (!(exception instanceof VoiceChatProviderError)) {
    return createError({
      message: `${providerName} did not answer`,
      status: 504,
      code: 'voice-chat-provider-timeout',
      why: 'The voice session could not be created in time.',
      fix: 'Try again in a moment.',
    })
  }

  const { status, reason } = exception

  if (status === 402 || (reason && NO_CREDIT_REASONS.has(reason))) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} account is out of credits`,
      status: PROVIDER_PAYMENT_STATUS,
      code: 'voice-chat-no-credits',
      fix: `Add credits in your ${providerName} account, then try again.`,
    })
  }

  if (reason === SPENDING_CAP_REASON) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} project reached its monthly spending cap`,
      status: PROVIDER_PAYMENT_STATUS,
      code: 'voice-chat-spending-cap',
      fix: `Raise the cap in your ${providerName} account, or pick another `
        + 'voice chat model in Preferences.',
    })
  }

  if (reason && EXPIRED_KEY_REASONS.has(reason)) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} key has expired`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-chat-key-expired',
      fix: `Create a new key in the ${providerName} dashboard and replace `
        + 'the old one on the API Keys page.',
    })
  }

  if (
    status === 401
    || status === 403
    || (reason && REFUSED_KEY_REASONS.has(reason))
  ) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} key cannot start voice chats`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-chat-key-refused',
      why: `${providerName} answered ${status} for this key.`,
      fix: `Check the key and its permissions in the ${providerName} `
        + 'dashboard, or save a key with full access.',
    })
  }

  if (status === 429) {
    return createKeyError(keyOwner, {
      message: `${providerName} is limiting your voice chats`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-chat-provider-rate-limited',
      why: 'Your account reached a limit of the provider.',
      fix: 'Wait a moment, then try again.',
    })
  }

  return createError({
    message: 'The voice chat could not start',
    status: 502,
    code: 'voice-chat-provider-error',
    why: `${providerName} answered with an error (${status}).`,
    fix: 'Try again in a moment.',
  })
}
