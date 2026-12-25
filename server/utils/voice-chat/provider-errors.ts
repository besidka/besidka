import { createError } from 'evlog'
import {
  NO_CREDIT_REASON,
  REFUSED_KEY_REASON,
  SPENDING_CAP_REASON,
  VoiceChatProviderError,
} from '~~/server/utils/voice-chat/provider-request'

const EXPIRED_KEY_REASONS = new Set(['expired_secret_key', 'expired_api_key'])

/** Google and xAI answer 400 for a key that they do not know. */
const REFUSED_KEY_REASONS = new Set(['API_KEY_INVALID', REFUSED_KEY_REASON])

const NO_CREDIT_REASONS = new Set([
  NO_CREDIT_REASON,
  'billing_hard_limit_reached',
])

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
    return createError({
      message: `Your ${providerName} account is out of credits`,
      status: 502,
      code: 'voice-chat-no-credits',
      fix: `Add credits in your ${providerName} account, then try again.`,
    })
  }

  if (reason === SPENDING_CAP_REASON) {
    return createError({
      message: `Your ${providerName} project reached its monthly spending cap`,
      status: 502,
      code: 'voice-chat-spending-cap',
      fix: `Raise the cap in your ${providerName} account, or pick another `
        + 'voice chat model in Preferences.',
    })
  }

  if (reason && EXPIRED_KEY_REASONS.has(reason)) {
    return createError({
      message: `Your ${providerName} key has expired`,
      status: 502,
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
    return createError({
      message: `Your ${providerName} key cannot start voice chats`,
      status: 502,
      code: 'voice-chat-key-refused',
      why: `${providerName} answered ${status} for this key.`,
      fix: `Check the key and its permissions in the ${providerName} `
        + 'dashboard, or save a key with full access.',
    })
  }

  if (status === 429) {
    return createError({
      message: `${providerName} is limiting your voice chats`,
      status: 502,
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
