import type {
  ChatErrorCode,
  ChatErrorPayload,
  ChatToolCallErrorKind,
} from '#shared/types/chat-errors.d'
import type { GatewayId } from '#shared/types/gateways.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import type { ResearchProviderId } from '#shared/types/research.d'
import type { RequestEvent } from 'nuxt/server'
import { getRequestHeader } from 'nuxt/server'
import { providerMeta } from '#shared/utils/provider-meta'
import {
  InvalidToolInputError,
  NoSuchToolError,
  ToolChoiceViolationError,
} from 'ai'
import {
  getProviderDisplayName,
  summarizeProviderError,
  unwrapRetryError,
} from '~~/server/utils/chats/provider-error-summary'
import { ResearchAdapterError } from '~~/server/utils/research/adapter-error'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import { ORGANIZATION_LIMIT_REACHED_CODE } from '#shared/utils/organization-usage'
import { isLimitReachedError } from '~~/server/utils/keys/usage-limit'
import { isFreeAccessError } from '~~/server/utils/site/limit-errors'
import { removeKeyFragments } from '~~/server/utils/keys/key-fragments'
import {
  ASK_KEY_MANAGER_TO_CHECK,
  isOrganizationKeyMissing,
  removeAccountDetails,
  SITE_KEY_ERROR_COPY,
  toOrganizationKeyCopy,
} from '~~/server/utils/keys/owner-copy'

const chatErrorCodes: ChatErrorCode[] = [
  'provider-rate-limit',
  'provider-quota-exceeded',
  'provider-unavailable',
  'provider-auth',
  'provider-model-restricted',
  'provider-model-not-found',
  'generation-busy',
  'storage-quota',
  'provider-safety',
  'invalid-provider-output',
  'image-save-failed',
  'source-image-unavailable',
  'message-persist-failed',
  'chat-request-invalid',
  'research-tier-required',
  'research-verification-required',
  'research-paid-tier-required',
  'research-timeout',
  'research-cancelled',
  'research-start-failed',
  'clarification-failed',
  'assistant-empty-answer',
  'provider-queued',
  'provider-stalled',
  'generation-time-limit',
  'connector-consent-required',
  'organization-limit-reached',
  'free-access-limit',
  'free-access-too-long',
  'free-access-busy',
  'unknown',
]

const EVLOG_ERROR_BRAND = Symbol.for('evlog.error.brand')

interface BesidkaToolError extends Error {
  code?: string
  status: number
  why?: string
  fix?: string
}

interface NormalizeChatErrorInput {
  error: unknown
  event?: RequestEvent
  providerId?: SupportedProviderId | GatewayId
  code?: ChatErrorCode
  message?: string
  why?: string
  fix?: string
  status?: number
  usesGoogleSearch?: boolean
  /** Who owns the key of the request. A person when it is left out. */
  keyOwner?: KeyOwnerType
}

/** The codes that somebody with access to the key can fix. */
const KEY_ERROR_CODES: ReadonlySet<ChatErrorCode> = new Set([
  'provider-auth',
  'provider-quota-exceeded',
  'provider-model-restricted',
  'provider-model-not-found',
  'research-tier-required',
  'research-verification-required',
  'research-paid-tier-required',
])

/** Advice that sends a person to the keys of their own profile. */
const PERSONAL_KEYS_ADVICE_PATTERN = /\bProfile\b.*\bkeys\b/i

const ORGANIZATION_SEARCH_QUOTA_FIX = 'Turn web search off, search with '
  + 'Brave or Exa, or ask an owner or admin of the organization to add '
  + 'billing in Google AI Studio.'

/**
 * The same error for a member of an organization, who can neither see nor
 * change its keys. A provider may repeat a part of the key in any message,
 * so every text loses it.
 */
function toOrganizationChatError(error: ChatErrorPayload): ChatErrorPayload {
  if (!KEY_ERROR_CODES.has(error.code)) {
    return {
      ...error,
      message: removeKeyFragments(error.message),
      ...(error.why ? { why: removeKeyFragments(error.why) } : {}),
      ...(error.fix
        ? {
          fix: PERSONAL_KEYS_ADVICE_PATTERN.test(error.fix)
            ? ASK_KEY_MANAGER_TO_CHECK
            : removeKeyFragments(error.fix),
        }
        : {}),
    }
  }

  return {
    ...error,
    ...toOrganizationKeyCopy(error),
    ...(error.isGoogleSearchQuota
      ? { fix: ORGANIZATION_SEARCH_QUOTA_FIX }
      : {}),
    keyOwner: 'organization',
  }
}

/**
 * The errors that a person may read as they are on a key of the site: Besidka
 * made them, or they are about the message and not about the account.
 */
const SITE_KEY_OPEN_CODES: ReadonlySet<ChatErrorCode> = new Set([
  'generation-busy',
  'storage-quota',
  'provider-safety',
  'invalid-provider-output',
  'image-save-failed',
  'source-image-unavailable',
  'message-persist-failed',
  'chat-request-invalid',
  'assistant-empty-answer',
  'provider-queued',
  'provider-stalled',
  'generation-time-limit',
  'connector-consent-required',
  'organization-limit-reached',
  'free-access-limit',
  'free-access-too-long',
  'free-access-busy',
])

const SITE_PROVIDER_UNAVAILABLE_COPY = {
  message: 'The provider failed to process this request.',
  why: 'The provider of this model has a problem right now.',
  fix: 'Try again later or choose another model.',
}
const CHAT_TOO_LONG_PATTERN
  = /\bprompt is too long\b|\bcontext[_ ](?:length|window)\b|\bmaximum (?:context|prompt) length\b|\binput token count\b[^.\n]{0,80}\bexceeds\b/i
const CHAT_TOO_LONG_COPY = {
  message: 'This chat is too long for the model.',
  why: undefined,
  fix: 'Start a new chat, or choose a model that reads longer chats.',
}

const FILE_TERM = '(?:image|file|document|pdf|attachment)'
const FILE_TOO_LARGE_PATTERN = new RegExp([
  `\\b${FILE_TERM}s?\\b[^\\n]{0,80}\\b(?:exceeds?|too (?:large|big))\\b`,
  '\\brequest(?: payload)?(?: size)? exceeds the (?:limit|maximum)\\b',
  '\\brequest_too_large\\b',
  '\\bmaximum of \\d+ pdf pages\\b',
].join('|'), 'i')
const FILE_UNREADABLE_PATTERN = new RegExp([
  `\\b(?:could not|unable to|cannot|failed to) (?:process|read|decode|parse)`
  + `\\b[^\\n]{0,40}\\b${FILE_TERM}`,
  `\\b(?:unsupported|invalid|corrupt(?:ed)?) ${FILE_TERM}\\b`,
  `\\b${FILE_TERM}\\b[^\\n]{0,60}\\b(?:not (?:represent )?(?:a )?valid`
  + '|has no pages|password[- ]protected)\\b',
].join('|'), 'i')
const ACCOUNT_LIMIT_PATTERN = /\b(?:quotas?|billing|credits?|rate limits?)\b/i
const FILE_TOO_LARGE_COPY = {
  message: 'An attached file is too large for this model.',
  why: undefined,
  fix: 'Attach a smaller one, or remove it and send the message again.',
}
const FILE_UNREADABLE_COPY = {
  message: 'The model could not read an attached file.',
  why: undefined,
  fix: 'Attach it in another format, or remove it and send the message again.',
}

/**
 * The advice for a plain 400 that is about the message and not about the
 * account, so waiting would not help (BES-801). The words are Besidka's own:
 * those of the provider can name the account.
 */
function findMessageProblemCopy(message: string) {
  if (CHAT_TOO_LONG_PATTERN.test(message)) {
    return CHAT_TOO_LONG_COPY
  }

  if (ACCOUNT_LIMIT_PATTERN.test(message)) {
    return null
  }

  if (FILE_TOO_LARGE_PATTERN.test(message)) {
    return FILE_TOO_LARGE_COPY
  }

  return FILE_UNREADABLE_PATTERN.test(message) ? FILE_UNREADABLE_COPY : null
}

/**
 * The same error on a key of the site (BES-800). The provider talks about the
 * account of the site, and it reports many problems of an account as a plain
 * 400. So every error gets the text of the site, except the ones that are known
 * to be about the message. The reason of the provider stays in the logs
 * (`siteKeyReason`).
 */
function toSiteChatError(
  error: ChatErrorPayload,
  source: unknown,
): ChatErrorPayload {
  const messageProblemCopy = error.code === 'unknown'
    && !isBesidkaToolError(source)
    ? findMessageProblemCopy(error.message)
    : null

  if (messageProblemCopy) {
    return { ...error, ...messageProblemCopy }
  }

  const isAboutMessage = SITE_KEY_OPEN_CODES.has(error.code)
    || SITE_KEY_OPEN_MESSAGES.has(error.message)
    || (error.code === 'unknown' && isBesidkaToolError(source))

  if (isAboutMessage) {
    return {
      ...error,
      message: removeAccountDetails(error.message),
      ...(error.why ? { why: removeAccountDetails(error.why) } : {}),
      ...(error.fix ? { fix: removeAccountDetails(error.fix) } : {}),
    }
  }

  if (error.code === 'provider-unavailable') {
    return { ...error, ...SITE_PROVIDER_UNAVAILABLE_COPY }
  }

  return {
    ...error,
    ...SITE_KEY_ERROR_COPY,
    isGoogleSearchQuota: undefined,
    keyOwner: 'site',
  }
}

export function normalizeChatError(
  input: NormalizeChatErrorInput,
): ChatErrorPayload {
  if (isOrganizationKeyMissing(input.error)) {
    return {
      code: 'provider-auth',
      message: input.error.message,
      why: input.error.why,
      fix: input.error.fix,
      status: input.error.status,
      requestId: input.event ? getRequestId(input.event) : undefined,
      providerId: input.providerId,
      keyOwner: 'organization',
    }
  }

  if (isLimitReachedError(input.error)) {
    return {
      code: ORGANIZATION_LIMIT_REACHED_CODE,
      message: input.error.message,
      why: input.error.why,
      fix: input.error.fix,
      status: input.error.status,
      requestId: input.event ? getRequestId(input.event) : undefined,
    }
  }

  const refusal = unwrapRetryError(input.error)

  if (isFreeAccessError(refusal)) {
    return {
      code: refusal.code,
      message: refusal.message,
      why: refusal.why,
      fix: refusal.fix,
      status: refusal.status,
      requestId: input.event ? getRequestId(input.event) : undefined,
      providerId: input.providerId,
      keyOwner: 'site',
      isOwnKeyOffered: refusal.isOwnKeyOffered,
    }
  }

  const error = describeChatError(input)

  if (input.keyOwner === 'site') {
    return toSiteChatError(error, input.error)
  }

  if (input.keyOwner !== 'organization') {
    return error
  }

  return input.code === 'clarification-failed'
    ? toOrganizationClarificationError(input, error)
    : toOrganizationChatError(error)
}

/** A refused key does not get better on "Retry", so the reason is named. */
function toOrganizationClarificationError(
  input: NormalizeChatErrorInput,
  error: ChatErrorPayload,
): ChatErrorPayload {
  const cause = describeChatError({
    ...input,
    code: undefined,
    message: undefined,
  })

  if (!KEY_ERROR_CODES.has(cause.code)) {
    return toOrganizationChatError(error)
  }

  const keyError = toOrganizationChatError(cause)

  return {
    ...error,
    why: keyError.message,
    fix: keyError.fix,
    keyOwner: 'organization',
  }
}

function describeChatError(input: NormalizeChatErrorInput): ChatErrorPayload {
  const structuredError = getStructuredChatError(input.error)

  if (structuredError) {
    const structuredMessage = input.message || structuredError.message

    return {
      code: input.code || structuredError.code,
      message: structuredMessage,
      why: dedupeChatErrorWhy(
        structuredMessage,
        input.why || structuredError.why,
      ),
      fix: input.fix || structuredError.fix,
      status: input.status ?? structuredError.status ?? 500,
      requestId: structuredError.requestId
        || (input.event ? getRequestId(input.event) : undefined),
      providerId: input.providerId || structuredError.providerId,
      providerRequestId: structuredError.providerRequestId,
      isGoogleSearchQuota: structuredError.isGoogleSearchQuota,
      ...(structuredError.keyOwner
        ? { keyOwner: structuredError.keyOwner }
        : {}),
    }
  }

  const providerError = unwrapRetryError(input.error)
  const providerStatus = getErrorStatus(providerError)
  const providerRequestId = getProviderRequestId(providerError)
  const requestId = input.event
    ? getRequestId(input.event)
    : undefined
  const classifiedMessage = getErrorMessage(input.error)
  const errorMessage = getErrorMessage(providerError) || classifiedMessage
  const status = input.status ?? providerStatus ?? 500
  const code = input.code || resolveChatErrorCode(
    classifiedMessage,
    providerStatus,
  )
  const billingLimit = code === 'provider-quota-exceeded'
    ? readBillingLimit(classifiedMessage)
    : undefined
  const isGoogleSearchQuota = code === 'provider-quota-exceeded'
    && !billingLimit
    && !!input.usesGoogleSearch
  const message = input.message
    || getBillingLimitMessage(billingLimit, input.providerId)
    || getPreferredChatMessage({
      code,
      errorMessage,
      status,
    })
    || getDefaultChatMessage(code, input.providerId)

  return {
    code,
    message,
    why: dedupeChatErrorWhy(
      message,
      input.why
      || getProviderSummary(code, providerError, input.providerId)
      || getDefaultChatWhy(code, errorMessage),
    ),
    fix: input.fix
      || getBillingLimitFix(billingLimit, input.providerId)
      || (isGoogleSearchQuota ? GOOGLE_SEARCH_QUOTA_FIX : undefined)
      || getDefaultChatFix(code, errorMessage, input.providerId),
    status,
    requestId,
    providerId: input.providerId,
    providerRequestId,
    isGoogleSearchQuota: isGoogleSearchQuota || undefined,
  }
}

type BillingLimit = 'spend-cap' | 'credit-balance'

const SPEND_CAP_PATTERN = /\bspend(?:ing)? cap\b/i
const CREDIT_BALANCE_PATTERN = /credit balance is too low/i
const GOOGLE_SPEND_CAP_FIX = 'Raise or remove the monthly spend cap on the'
  + ' Spend page in Google AI Studio (aistudio.google.com/spend). A billing'
  + ' account cap resets on the 1st of the month.'

/**
 * A spend cap the user set (Google AI Studio's monthly spend cap: 429
 * `RESOURCE_EXHAUSTED` "Your project has exceeded its monthly spending
 * cap") or an empty prepaid balance (Anthropic: 400 "Your credit balance is
 * too low to access the Anthropic API") is not a throttle or an outage:
 * retrying cannot help until the user changes their billing.
 */
function readBillingLimit(
  errorMessage: string | undefined,
): BillingLimit | undefined {
  if (!errorMessage) {
    return undefined
  }

  if (SPEND_CAP_PATTERN.test(errorMessage)) {
    return 'spend-cap'
  }

  return CREDIT_BALANCE_PATTERN.test(errorMessage)
    ? 'credit-balance'
    : undefined
}

function getBillingLimitMessage(
  billingLimit: BillingLimit | undefined,
  providerId: SupportedProviderId | GatewayId | undefined,
): string | undefined {
  const name = getProviderDisplayName(providerId) ?? 'provider'

  if (billingLimit === 'spend-cap') {
    return `Your ${name} API key reached its spend cap.`
  }

  return billingLimit === 'credit-balance'
    ? `Your ${name} account is out of credits.`
    : undefined
}

function getBillingLimitFix(
  billingLimit: BillingLimit | undefined,
  providerId: SupportedProviderId | GatewayId | undefined,
): string | undefined {
  if (billingLimit === 'spend-cap') {
    return providerId === 'google'
      ? GOOGLE_SPEND_CAP_FIX
      : 'Raise the spend cap in your provider\'s billing settings, or switch'
        + ' to a different saved key.'
  }

  return billingLimit === 'credit-balance'
    ? 'Add credits in your provider\'s billing settings, or switch to a'
    + ' different saved key.'
    : undefined
}

/**
 * Google Search on Gemini 3 and newer is not part of the free tier. Google
 * answers such a request with the same 429 "You exceeded your current quota"
 * as an empty daily quota, so the text names both causes.
 */
const GOOGLE_SEARCH_QUOTA_FIX = 'On a free Google key, Google\'s built-in web'
  + ' search does not work and each model has a small daily limit. Turn web'
  + ' search off, search with Brave or Exa, or add billing in Google AI'
  + ' Studio.'

const PROVIDER_SUMMARY_CODES: ReadonlySet<ChatErrorCode> = new Set([
  'provider-unavailable',
  'provider-quota-exceeded',
  'provider-rate-limit',
])

/**
 * The provider's own status and short message for the codes where it tells
 * the user something the generic copy cannot (a spend cap, a quota, an
 * outage). Built by `summarizeProviderError`, which is limited to 402, 429
 * and 5xx and never carries URLs, keys or request content.
 */
function getProviderSummary(
  code: ChatErrorCode,
  error: unknown,
  providerId: SupportedProviderId | GatewayId | undefined,
): string | undefined {
  return PROVIDER_SUMMARY_CODES.has(code)
    ? summarizeProviderError(error, providerId)
    : undefined
}

export const MODEL_TOOL_CALL_ERROR_STATUS = 422
export const MODEL_TOOL_CALL_ERROR_CODE: ChatErrorCode
  = 'invalid-provider-output'
export const UNAVAILABLE_TOOL_ERROR_KIND: ChatToolCallErrorKind
  = 'unavailable-tool'
export const INVALID_TOOL_INPUT_ERROR_KIND: ChatToolCallErrorKind
  = 'invalid-tool-input'

const INVALID_TOOL_INPUT_MESSAGE_PATTERN
  = /^(?:AI_InvalidToolInputError: )?Invalid input for tool ([^:\s]+):/
const UNAVAILABLE_TOOL_MESSAGE_PATTERN
  = /^(?:AI_NoSuchToolError: )?Model tried to call unavailable tool '([^']+)'/

interface ModelToolCallErrorDetails {
  kind: ChatToolCallErrorKind
  toolName: string
}

function readToolChoiceViolationToolName(
  error: ToolChoiceViolationError,
): string {
  const toolNames = error.content.flatMap((part) => {
    return part.type === 'tool-call' ? [part.toolName] : []
  })

  return toolNames.length > 0 ? toolNames.join(', ') : 'unknown'
}

/**
 * The SDK hands `onError` the error object for a `tool-input-error` chunk but
 * only that error's string form (`AI_<Name>: <message>`) for the
 * `tool-output-error` that follows it, so both shapes are recognized; the
 * patterns are the SDK's own `InvalidToolInputError` and `NoSuchToolError`
 * message formats. A tool call on a step whose `toolChoice` is `none` (the
 * tool loop's forced final step) is a `ToolChoiceViolationError` since
 * `ai@7.0.153` and maps to the same `unavailable-tool` kind; a violated
 * `required` or named tool choice is left to the normal error handling.
 */
function readModelToolCallError(
  error: unknown,
): ModelToolCallErrorDetails | undefined {
  if (InvalidToolInputError.isInstance(error)) {
    return { kind: INVALID_TOOL_INPUT_ERROR_KIND, toolName: error.toolName }
  }

  if (NoSuchToolError.isInstance(error)) {
    return { kind: UNAVAILABLE_TOOL_ERROR_KIND, toolName: error.toolName }
  }

  if (
    ToolChoiceViolationError.isInstance(error)
    && error.toolChoice.type === 'none'
  ) {
    return {
      kind: UNAVAILABLE_TOOL_ERROR_KIND,
      toolName: readToolChoiceViolationToolName(error),
    }
  }

  if (typeof error !== 'string') {
    return undefined
  }

  const invalidInputMatch = INVALID_TOOL_INPUT_MESSAGE_PATTERN.exec(error)

  if (invalidInputMatch?.[1]) {
    return {
      kind: INVALID_TOOL_INPUT_ERROR_KIND,
      toolName: invalidInputMatch[1],
    }
  }

  const unavailableToolMatch = UNAVAILABLE_TOOL_MESSAGE_PATTERN.exec(error)

  if (unavailableToolMatch?.[1]) {
    return {
      kind: UNAVAILABLE_TOOL_ERROR_KIND,
      toolName: unavailableToolMatch[1],
    }
  }

  return undefined
}

export function isInvalidToolInputError(error: unknown): boolean {
  return readModelToolCallError(error)?.kind === INVALID_TOOL_INPUT_ERROR_KIND
}

/**
 * `toUIMessageStream()` passes every tool part's error through the same
 * `onError` as a real stream failure, so a tool call the model itself got
 * wrong would otherwise become an `unknown` 500 attributed to the provider.
 * `gpt-oss` calls a declared search tool with its built-in browser's
 * `{ cursor, id }` arguments and calls undeclared tools such as `open_file`;
 * neither is a provider failure. The payload carries a stable `kind`, which
 * `withSearchAnswerGuarantee()` matches to drop the expected rejection of a
 * call on the forced step. Returns `undefined`
 * for any other error so the caller keeps its normal handling.
 */
export function normalizeModelToolCallError(input: {
  error: unknown
  event?: RequestEvent
  providerId?: SupportedProviderId | GatewayId
  keyOwner?: KeyOwnerType
}): ChatErrorPayload | undefined {
  const details = readModelToolCallError(input.error)

  if (!details) {
    return undefined
  }

  const chatError = normalizeChatError({
    error: input.error,
    event: input.event,
    providerId: input.providerId,
    keyOwner: input.keyOwner,
    code: MODEL_TOOL_CALL_ERROR_CODE,
    status: MODEL_TOOL_CALL_ERROR_STATUS,
    message: 'The model sent an invalid tool call.',
    why: details.kind === INVALID_TOOL_INPUT_ERROR_KIND
      ? `The model called ${details.toolName} with input that does not `
      + 'match its schema.'
      : `The model called an unavailable tool: ${details.toolName}.`,
    fix: 'Retry the message, or pick another model.',
  })

  return { ...chatError, kind: details.kind }
}

/**
 * A tool's `execute` throws Besidka's own `createError()` for a refusal or a
 * failed call (a search key the provider rejected, the web search guard, an
 * image that could not be generated). `toUIMessageStream()` hands that error
 * to the same `onError` as a real stream failure, and a status of 401 or 403
 * would be classified as a rejected provider credential. The payload keeps
 * the error's own message, guidance and status; its code is the error's own
 * chat error code when it carries one (image generation does) and `unknown`
 * otherwise, so no status is turned into a provider failure. Returns
 * `undefined` for any other error, and for one that already carries a
 * structured chat error payload, so the caller keeps its normal handling.
 * A tool such as web search may use a key of the organization, whatever key
 * the model has, so the space decides the words. Only an image comes from the
 * key of the model, and only its errors have the code of a key error.
 */
export function normalizeToolExecutionError(input: {
  error: unknown
  event?: RequestEvent
  isInOrganization?: boolean
  modelKeyOwner?: KeyOwnerType
}): ChatErrorPayload | undefined {
  const { error } = input

  if (!isBesidkaToolError(error) || isFreeAccessError(error)) {
    return undefined
  }

  if (parseStructuredChatError(error.message)) {
    return undefined
  }

  const chatError: ChatErrorPayload = {
    code: isChatErrorCode(error.code) ? error.code : 'unknown',
    message: error.message,
    why: error.why,
    fix: error.fix,
    status: error.status,
    requestId: input.event ? getRequestId(input.event) : undefined,
  }

  const isOwnKeyRefused = input.modelKeyOwner === 'user'
    && KEY_ERROR_CODES.has(chatError.code)

  return input.isInOrganization && !isOwnKeyRefused
    ? toOrganizationChatError(chatError)
    : chatError
}

/**
 * A raw upstream message with no dedicated classification (an `unknown`
 * code, or a structured error whose `why` was never set independently) ends
 * up assigned to both `message` and `why` — see the "no endpoints available"
 * OpenRouter case that surfaced this: the toast showed the identical
 * sentence twice. `why` exists to add detail beyond the headline message, so
 * an identical `why` carries no information and is dropped.
 */
function dedupeChatErrorWhy(
  message: string,
  why: string | undefined,
): string | undefined {
  return why && why !== message ? why : undefined
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER_PATTERN = /[\x00-\x1F\x7F]/
const HEADER_VALUE_ERROR_PATTERN
  = /invalid header|not a legal header|illegal header/i

/**
 * A malformed credential (for example a pasted API token or Cloudflare
 * account/gateway id with a trailing control character) can make the Fetch
 * API's `Headers` constructor throw a `TypeError` whose message embeds the
 * raw invalid value verbatim — e.g. Node/undici's
 * `Headers.append: "<value>" is an invalid header value.`. An error message
 * that contains a raw control character, or that reads like one of these
 * header-construction errors, is treated as a potential credential leak
 * rather than surfaced to the client or logs.
 */
function looksLikeHeaderValueLeak(message: string): boolean {
  return CONTROL_CHARACTER_PATTERN.test(message)
    || HEADER_VALUE_ERROR_PATTERN.test(message)
}

const IMAGE_INPUT_UNSUPPORTED_PATTERN = /image input|does not support image/i
const NO_ENDPOINTS_AVAILABLE_PATTERN = /no endpoints (found|available)/i
const IMAGE_TERM_PATTERN = /image/i
const IMAGE_INPUT_REJECTION_MESSAGE = 'This model does not support image'
  + ' input. Remove the attached image or switch to a vision-capable model.'
const MODEL_CANNOT_READ_PDF_PATTERN
  = /(?:(?:does not|doesn't|do not|don't|not) support(?:ed)?|cannot read|can't read|unable to read)[^.\n]{0,40}\b(?:pdf|application\/pdf)\b/i
const PDF_INPUT_NOT_SUPPORTED_PATTERN
  = /\b(?:pdf|application\/pdf)\b(?:\s+(?:input|inputs|files?|content|documents?|media type))?\s+(?:is|are)\s+not\s+supported/i
const UNSUPPORTED_MEDIA_TYPE_PDF_PATTERN
  = /\bunsupported\s+(?:file |media |mime |content )?(?:type|format)\b[^.\n]{0,30}\b(?:pdf|application\/pdf)\b/i
const PDF_INPUT_REJECTION_MESSAGE = 'This model does not support PDF input.'
  + ' Remove the attached PDF or switch to a model that reads PDFs.'
const SITE_KEY_OPEN_MESSAGES: ReadonlySet<string> = new Set([
  IMAGE_INPUT_REJECTION_MESSAGE,
  PDF_INPUT_REJECTION_MESSAGE,
  CHAT_TOO_LONG_COPY.message,
  FILE_TOO_LARGE_COPY.message,
  FILE_UNREADABLE_COPY.message,
])

/**
 * Some gateways/providers reject an image attachment at request time with a
 * raw, unhelpful upstream message instead of a normal 400 the client-side
 * vision gate would have already caught before sending (see
 * `docs/providers/gateways.md` — Cloudflare's catalog exposes no modality
 * data at all, so the client-side gate fails open for it specifically;
 * OpenRouter has also been observed returning this for some routed
 * models). Detected by
 * content rather than status code or provider, since the same wording can
 * come from either gateway.
 */
function looksLikeImageInputRejection(message: string): boolean {
  if (IMAGE_INPUT_UNSUPPORTED_PATTERN.test(message)) {
    return true
  }

  return NO_ENDPOINTS_AVAILABLE_PATTERN.test(message)
    && IMAGE_TERM_PATTERN.test(message)
}

/**
 * A provider that cannot read an attached PDF rejects it with a raw upstream
 * message (for example `application/pdf is not supported`). The newest-message
 * gate in the chat handler normally catches this first; this is the fallback
 * for providers whose catalog advertises `pdf` the account's routing cannot
 * honor. The patterns only match wording that says the model, input,
 * file or media type does not support PDF, so unrelated PDF errors (an
 * encrypted file, an unsupported page size, a parse failure) never match.
 */
function looksLikePdfInputRejection(message: string): boolean {
  return MODEL_CANNOT_READ_PDF_PATTERN.test(message)
    || PDF_INPUT_NOT_SUPPORTED_PATTERN.test(message)
    || UNSUPPORTED_MEDIA_TYPE_PDF_PATTERN.test(message)
}

/**
 * A gateway reporting no routable upstream for the selected model (observed
 * from OpenRouter's auto-router: "No endpoints available for any resolved
 * ... models: <model>") is a deterministic routing failure, not a transient
 * one — retrying the identical request hits the identical routing decision.
 * "Retry the message" is actively wrong advice here.
 */
function looksLikeNoAvailableEndpointsError(message: string): boolean {
  return NO_ENDPOINTS_AVAILABLE_PATTERN.test(message)
}

function getPreferredChatMessage(input: {
  code: ChatErrorCode
  errorMessage: string | undefined
  status: number
}): string | undefined {
  if (
    !input.errorMessage
    || input.code === 'provider-auth'
    || input.code === 'provider-model-restricted'
    || input.code === 'provider-model-not-found'
  ) {
    return undefined
  }

  if (looksLikeImageInputRejection(input.errorMessage)) {
    return IMAGE_INPUT_REJECTION_MESSAGE
  }

  if (looksLikePdfInputRejection(input.errorMessage)) {
    return PDF_INPUT_REJECTION_MESSAGE
  }

  if (input.code === 'chat-request-invalid') {
    return input.errorMessage
  }

  /**
   * Unlike `chat-request-invalid` (always a caller-controlled, safe-to-show
   * validation message), an `unknown` error can originate from any
   * unclassified exception thrown anywhere in the request — including a
   * `Headers` construction failure that embeds a raw credential or header
   * value (see `looksLikeHeaderValueLeak`). Redacting only that narrow,
   * detectable case — rather than every `unknown` message outright —
   * preserves legitimate, non-sensitive `unknown`-coded messages (for
   * example client-side setup validation like "Please select a model to
   * continue.") while still closing the credential-leak path.
   */
  if (input.code === 'unknown') {
    return looksLikeHeaderValueLeak(input.errorMessage)
      ? undefined
      : input.errorMessage
  }

  if (
    input.status >= 400
    && input.status < 500
    && input.status !== 429
  ) {
    return input.errorMessage
  }

  return undefined
}

export function serializeChatError(
  input: NormalizeChatErrorInput,
): string {
  return JSON.stringify(normalizeChatError(input))
}

interface MapResearchProviderErrorInput {
  error: unknown
  keyOwner?: KeyOwnerType
  providerId: ResearchProviderId
  event?: RequestEvent
  code?: ChatErrorCode
  message?: string
}

export function mapResearchProviderError(
  input: MapResearchProviderErrorInput,
): ChatErrorPayload {
  const classifiedCode = resolveResearchErrorCode(
    input.providerId,
    getResearchAdapterErrorStatus(input.error),
    getResearchAdapterErrorText(input.error),
  )

  return normalizeChatError({
    error: input.error,
    event: input.event,
    providerId: input.providerId,
    keyOwner: input.keyOwner,
    code: classifiedCode || input.code,
    message: classifiedCode ? undefined : input.message,
  })
}

function resolveResearchErrorCode(
  providerId: ResearchProviderId,
  status: number | undefined,
  bodyText: string,
): ChatErrorCode | undefined {
  const normalizedText = bodyText.toLowerCase()

  if (providerId === 'openai') {
    if (status === 403 && normalizedText.includes('verif')) {
      return 'research-verification-required'
    }

    if (
      status === 403
      || normalizedText.includes('model_not_found')
      || normalizedText.includes('tier')
      || normalizedText.includes('free tier')
    ) {
      return 'research-tier-required'
    }
  }

  if (
    providerId === 'google'
    && status === 403
    && normalizedText.includes('permission')
  ) {
    return 'research-paid-tier-required'
  }

  if (status === 401) {
    return 'provider-auth'
  }

  return undefined
}

function getResearchAdapterErrorStatus(error: unknown): number | undefined {
  return error instanceof ResearchAdapterError ? error.status : undefined
}

function getResearchAdapterErrorText(error: unknown): string {
  return error instanceof ResearchAdapterError ? error.message : ''
}

/**
 * Matches only Vercel AI Gateway's free-tier "RestrictedModelsError" wording
 * (see `docs/providers/gateways.md`). This is deliberately narrow — it is
 * not a general classifier for every 403, which must keep mapping to
 * `provider-auth`.
 */
const MODEL_ACCESS_RESTRICTED_PATTERN
  = /do not have access to this model|upgrade to paid credits/i

/**
 * A provider answering that the requested model does not exist for this key:
 * a 404 (Moonshot `resource_not_found_error`, Google `NOT_FOUND`, OpenRouter)
 * or OpenAI's `model_not_found` wording.
 */
const MODEL_NOT_FOUND_PATTERN
  = /model_not_found|resource_not_found|the model .{1,80} does not exist/i

/**
 * A 400 that is really a rejected key: xAI answers a wrong key with
 * `400 invalid-argument: Incorrect API key provided`, Google with
 * `API_KEY_INVALID`.
 */
const INVALID_KEY_BAD_REQUEST_PATTERN
  = /incorrect api key provided|api_key_invalid|api key not valid/i

function providerLabel(
  providerId: SupportedProviderId | GatewayId | undefined,
): string | undefined {
  return providerId ? providerMeta[providerId]?.label : undefined
}

function resolveChatErrorCode(
  errorMessage: string | undefined,
  status: number | undefined,
): ChatErrorCode {
  const normalizedMessage = errorMessage?.toLowerCase() || ''

  if (
    status === 402
    || normalizedMessage.includes('quota')
    || normalizedMessage.includes('insufficient_quota')
    || readBillingLimit(errorMessage)
  ) {
    return 'provider-quota-exceeded'
  }

  if (
    status === 429
    || normalizedMessage.includes('rate limit')
    || normalizedMessage.includes('too many requests')
  ) {
    return 'provider-rate-limit'
  }

  if (
    status === 403
    && MODEL_ACCESS_RESTRICTED_PATTERN.test(normalizedMessage)
  ) {
    return 'provider-model-restricted'
  }

  if (status === 401 || status === 403) {
    return 'provider-auth'
  }

  if (
    status === 400
    && INVALID_KEY_BAD_REQUEST_PATTERN.test(normalizedMessage)
  ) {
    return 'provider-auth'
  }

  if (status === 404 || MODEL_NOT_FOUND_PATTERN.test(normalizedMessage)) {
    return 'provider-model-not-found'
  }

  if (
    status !== undefined
    && status >= 500
    && status < 600
  ) {
    return 'provider-unavailable'
  }

  if (
    normalizedMessage.includes('temporarily unavailable')
    || normalizedMessage.includes('server had an error')
    || normalizedMessage.includes('failed after 3 attempts')
  ) {
    return 'provider-unavailable'
  }

  return 'unknown'
}

function getDefaultChatMessage(
  code: ChatErrorCode,
  providerId?: SupportedProviderId | GatewayId,
): string {
  const label = providerLabel(providerId)

  switch (code) {
    case 'provider-rate-limit':
      return 'The provider is rate limiting requests right now.'
    case 'provider-quota-exceeded':
      return label
        ? `Your ${label} key has no quota left for this request.`
        : 'The provider quota has been exceeded.'
    case 'provider-unavailable':
      return 'The provider failed to process this request.'
    case 'provider-auth':
      return label
        ? `${label} did not accept your API key.`
        : 'The provider rejected the API credentials.'
    case 'provider-model-restricted':
      return 'Your gateway account can\'t use this model.'
    case 'provider-model-not-found':
      return label
        ? `${label} does not offer this model to your account.`
        : 'The provider does not offer this model to your account.'
    case 'message-persist-failed':
      return 'The message could not be saved.'
    case 'chat-request-invalid':
      return 'The chat request is invalid.'
    case 'research-tier-required':
      return 'Deep research requires a paid tier on your OpenAI account.'
    case 'research-verification-required':
      return 'Your OpenAI organization needs verification for deep research.'
    case 'research-paid-tier-required':
      return 'Deep research requires a paid Google AI Studio tier.'
    case 'research-timeout':
      return 'The research run timed out.'
    case 'research-cancelled':
      return 'The research run was canceled.'
    case 'research-start-failed':
      return 'Could not start the research job.'
    case 'clarification-failed':
      return 'Could not prepare research questions.'
    case 'assistant-empty-answer':
      return 'The model finished searching but didn\'t write an answer.'
    case 'provider-queued':
      return 'The provider queued this request and did not start it.'
    case 'provider-stalled':
      return 'The model stopped responding.'
    case 'generation-time-limit':
      return 'This reply reached its time limit.'
    default:
      return 'The chat request failed.'
  }
}

function getDefaultChatWhy(
  code: ChatErrorCode,
  errorMessage: string | undefined,
): string | undefined {
  switch (code) {
    case 'provider-rate-limit':
      return 'The upstream model provider is temporarily throttling requests.'
    case 'provider-quota-exceeded':
      return 'The saved API key does not have enough remaining quota.'
    case 'provider-unavailable':
      return 'The upstream model provider returned an internal error.'
    case 'provider-auth':
      return 'The saved API key may be mistyped, revoked, from another'
        + ' account, or not allowed to use this model.'
    case 'provider-model-restricted':
      return errorMessage && !looksLikeHeaderValueLeak(errorMessage)
        ? errorMessage
        : undefined
    case 'provider-model-not-found':
      return 'Some models need a paid tier, a newer account or a specific'
        + ' region.'
    case 'message-persist-failed':
      return 'The response could not be stored in the database.'
    case 'chat-request-invalid':
      return errorMessage
    case 'research-tier-required':
      return 'OpenAI rejected deep research access for this API key.'
    case 'research-verification-required':
      return 'OpenAI requires organization verification before granting'
        + ' deep research agent access.'
    case 'research-paid-tier-required':
      return 'Google rejected deep research access for this API key.'
    case 'research-timeout':
      return 'The research run exceeded the maximum allowed time.'
    case 'research-cancelled':
      return 'The research job was canceled before it finished.'
    case 'research-start-failed':
      return errorMessage
    case 'clarification-failed':
      return errorMessage
    case 'assistant-empty-answer':
      return 'The model completed its tool calls without producing a'
        + ' final response.'
    case 'provider-queued':
      return 'The provider kept the request waiting in its queue and sent'
        + ' nothing back.'
    case 'provider-stalled':
      return 'The provider sent nothing for too long, so Besidka ended the'
        + ' reply.'
    case 'generation-time-limit':
      return 'One reply may run for at most nine minutes, tool calls'
        + ' included.'
    case 'unknown':
      return errorMessage && !looksLikeHeaderValueLeak(errorMessage)
        ? errorMessage
        : undefined
    default:
      return errorMessage
  }
}

function getDefaultChatFix(
  code: ChatErrorCode,
  errorMessage: string | undefined,
  providerId?: SupportedProviderId | GatewayId,
): string | undefined {
  const label = providerLabel(providerId)

  switch (code) {
    case 'provider-rate-limit':
      return 'Wait a moment and retry the message.'
    case 'provider-quota-exceeded':
      return providerId === 'google'
        ? 'Free Google keys have small limits per model. Try Gemini 3.5'
        + ' Flash-Lite, or add billing in Google AI Studio.'
        : 'Check your provider billing or switch to a different saved key.'
    case 'provider-unavailable':
      return 'Retry the message. If it keeps failing, try another model or provider.'
    case 'provider-auth':
      return label
        ? `Check your ${label} key on the API Keys page and try again.`
        : 'Update the provider API key in settings and try again.'
    case 'provider-model-not-found':
      return 'Pick another model and send the message again.'
    case 'provider-model-restricted':
      return 'Add paid credits to your gateway account, or choose a'
        + ' different model.'
    case 'message-persist-failed':
      return 'Retry the message. If it keeps failing, contact support with the request ID.'
    case 'research-tier-required':
      return 'Add billing to your OpenAI account (Tier 1+ required) and try again.'
    case 'research-verification-required':
      return 'Verify your organization at platform.openai.com/settings/organization/general, then retry.'
    case 'research-paid-tier-required':
      return 'Enable billing on your Google AI Studio key to use Deep Research.'
    case 'research-timeout':
      return 'Try a narrower topic or the Quick level.'
    case 'research-cancelled':
      return 'Start a new research run if you still need this report.'
    case 'research-start-failed':
      return 'Retry the request, or try a different research level.'
    case 'clarification-failed':
      return 'Retry the request.'
    case 'assistant-empty-answer':
      return 'Try again or pick another model.'
    case 'provider-queued':
      return 'The provider is busy. Retry later or pick another model.'
    case 'provider-stalled':
      return 'Retry the message, or pick another model.'
    case 'generation-time-limit':
      return 'Send "continue" to go on from what is saved.'
    default:
      return errorMessage && looksLikeNoAvailableEndpointsError(errorMessage)
        ? 'Try a different model or provider.'
        : 'Retry the message.'
  }
}

export function getRequestId(event: RequestEvent): string | undefined {
  try {
    return getRequestHeader(event, 'cf-ray')
      || getRequestHeader(event, 'x-request-id')
      || undefined
  } catch (exception) {
    void exception

    return undefined
  }
}

function getProviderRequestId(error: unknown): string | undefined {
  const record = asRecord(error)
  const headers = asRecord(record?.responseHeaders || record?.headers)
  const nestedError = asRecord(record?.cause || record?.error)

  if (isChatErrorPayload(record)) {
    return record.providerRequestId
  }

  return getHeaderValue(headers, 'x-request-id')
    || getHeaderValue(headers, 'request-id')
    || getHeaderValue(headers, 'openai-request-id')
    || getStringValue(nestedError?.requestId)
    || getStringValue(record?.providerRequestId)
    || getStringValue(record?.requestId)
    || extractProviderRequestIdFromText(getErrorMessage(error))
}

function getHeaderValue(
  headers: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  if (!headers) {
    return undefined
  }

  const matchedKey = Object.keys(headers).find((headerKey) => {
    return headerKey.toLowerCase() === key
  })

  if (!matchedKey) {
    return undefined
  }

  return getStringValue(headers[matchedKey])
}

function extractProviderRequestIdFromText(
  value: string | undefined,
): string | undefined {
  if (!value) {
    return undefined
  }

  const match = value.match(/request ID ([\w-]+)/i)

  return match?.[1]
}

function getErrorStatus(error: unknown): number | undefined {
  const record = asRecord(error)
  const nestedError = asRecord(record?.cause || record?.error)

  const candidates = [
    record?.statusCode,
    record?.status,
    nestedError?.statusCode,
    nestedError?.status,
  ]

  for (const candidate of candidates) {
    if (typeof candidate === 'number') {
      return candidate
    }
  }

  return undefined
}

function getErrorMessage(error: unknown): string | undefined {
  if (typeof error === 'string') {
    return error
  }

  if (error instanceof Error) {
    return error.message
  }

  const record = asRecord(error)

  return getStringValue(record?.message)
    || getStringValue(asRecord(record?.error)?.message)
}

function getStringValue(value: unknown): string | undefined {
  return typeof value === 'string'
    ? value
    : undefined
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  return value as Record<string, unknown>
}

function getStructuredChatError(
  error: unknown,
): ChatErrorPayload | undefined {
  if (isChatErrorPayload(error)) {
    return error
  }

  if (typeof error === 'string') {
    return parseStructuredChatError(error)
  }

  if (error instanceof Error) {
    return parseStructuredChatError(error.message)
  }

  const record = asRecord(error)

  if (!record) {
    return undefined
  }

  const nestedError = record.error

  if (isChatErrorPayload(nestedError)) {
    return nestedError
  }

  return parseStructuredChatError(getStringValue(record.message))
}

function parseStructuredChatError(
  value: string | undefined,
): ChatErrorPayload | undefined {
  if (!value?.trim().startsWith('{')) {
    return undefined
  }

  try {
    const parsed = JSON.parse(value) as unknown

    if (!isChatErrorPayload(parsed)) {
      return undefined
    }

    return parsed
  } catch (exception) {
    void exception

    return undefined
  }
}

function isChatErrorPayload(value: unknown): value is ChatErrorPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const record = value as Record<string, unknown>

  return isChatErrorCode(record.code)
    && typeof record.message === 'string'
}

/**
 * The check `EvlogError.isEvlogError()` makes, on the brand evlog registers
 * with `Symbol.for`. It is read here instead of importing `EvlogError` so
 * the many specs that replace the `evlog` module with a factory do not need
 * an `EvlogError` export for every route that reaches this file.
 */
function isBesidkaToolError(error: unknown): error is BesidkaToolError {
  return error instanceof Error
    && (error as unknown as Record<symbol, unknown>)[EVLOG_ERROR_BRAND] === true
}

export function isChatErrorCode(value: unknown): value is ChatErrorCode {
  return typeof value === 'string'
    && chatErrorCodes.includes(value as ChatErrorCode)
}
