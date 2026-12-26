import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import {
  NO_CREDIT_REASONS,
  PROVIDER_PAYMENT_STATUS,
  PROVIDER_REFUSAL_STATUS,
} from '~~/server/utils/voice-chat/provider-errors'
import {
  CLOUDFLARE_MISSING_PROVIDER_KEY,
  isExpiredKeyReason,
  isRefusedKey,
  readProviderReason,
} from '~~/server/utils/voice-input/provider-errors'

function createKeyError(
  reason: string | null,
  providerName: string,
) {
  if (isExpiredKeyReason(reason)) {
    return createError({
      message: `Your ${providerName} key has expired`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'read-aloud-key-expired',
      why: `${providerName} says this key expired or was revoked.`,
      fix: `Create a new key in the ${providerName} dashboard and replace `
        + 'the old one on the API Keys page.',
    })
  }

  return createError({
    message: `${providerName} refused your key`,
    status: PROVIDER_REFUSAL_STATUS,
    code: 'read-aloud-key-refused',
    why: 'The key is not valid or has no access to text to speech.',
    fix: `Check your ${providerName} key and its permissions, or pick `
      + 'another read aloud model in Preferences.',
  })
}

/** What the user can do about a piece that was not read. */
export function createReadAloudProviderError(
  exception: unknown,
  providerName: string,
) {
  if (exception instanceof Error && exception.name === 'TimeoutError') {
    return createError({
      message: 'The voice took too long',
      status: 504,
      code: 'read-aloud-provider-timeout',
      why: `${providerName} did not answer in time.`,
      fix: 'Try again in a moment.',
    })
  }

  const statusCode = APICallError.isInstance(exception)
    ? exception.statusCode
    : undefined
  const reason = readProviderReason(exception)

  if (statusCode === 402 || (reason && NO_CREDIT_REASONS.has(reason))) {
    return createError({
      message: `Your ${providerName} account is out of credits`,
      status: PROVIDER_PAYMENT_STATUS,
      code: 'read-aloud-no-credits',
      why: `${providerName} needs credits on your account to read aloud.`,
      fix: `Add credits in your ${providerName} account, or pick another `
        + 'read aloud model in Preferences.',
    })
  }

  if (reason === CLOUDFLARE_MISSING_PROVIDER_KEY) {
    return createError({
      message: 'Your AI Gateway needs this provider\'s key',
      status: PROVIDER_REFUSAL_STATUS,
      code: 'read-aloud-gateway-key',
      why: 'Your Cloudflare AI Gateway requires a stored provider key for '
        + 'partner models, and none is stored for this one.',
      fix: 'Store the provider\'s key in your AI Gateway, use Cloudflare '
        + 'credits, or pick another read aloud model in Preferences.',
    })
  }

  if (isRefusedKey(exception)) {
    return createKeyError(reason, providerName)
  }

  if (statusCode === 429) {
    return createError({
      message: `${providerName} is limiting your requests`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'read-aloud-provider-limit',
      why: `Your ${providerName} account reached a rate limit or a quota.`,
      fix: 'Wait a moment and try again, or pick another read aloud model '
        + 'in Preferences.',
    })
  }

  return createError({
    message: 'This part could not be read aloud',
    status: 502,
    code: 'read-aloud-provider-error',
    why: `${providerName} answered with an error${statusCode
      ? ` (${statusCode})`
      : ''}.`,
    fix: 'Try again in a moment, or pick another read aloud model in '
      + 'Preferences.',
  })
}
