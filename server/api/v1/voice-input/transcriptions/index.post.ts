import type {
  VoiceInputTranscriptionResponse,
} from '#shared/types/voice-input.d'
import {
  computeVoiceInputCost,
  resolveVoiceInputModel,
  VOICE_INPUT_DIRECT_PROVIDER_IDS,
  VOICE_INPUT_MAX_UPLOAD_BYTES,
  VOICE_INPUT_ROUTE_IDS,
  voiceInputMetaSchema,
  getVoiceInputRouteKeyProviderId,
  getVoiceInputTransferProviderId,
  isVoiceInputGatewayRoute,
} from '#shared/utils/voice-input'
import type { VoiceInputRouteId } from '#shared/utils/voice-input'
import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import { defineEventHandler, getRequestHeader } from 'nuxt/server'
import { providers } from '~~/providers'
import { consumeMemoryRateLimit } from '~~/server/utils/auth-rate-limit'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  assertLegalConsent,
  assertVoiceTransferConsent,
  readLegalConsent,
} from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  addVoiceCallCost,
  chainedCallKeyScope,
  findRunningChainedCall,
} from '~~/server/utils/voice-chat/calls'
import {
  NO_CREDIT_REASONS,
  PROVIDER_PAYMENT_STATUS,
  PROVIDER_REFUSAL_STATUS,
} from '~~/server/utils/voice-chat/provider-errors'
import {
  CLOUDFLARE_MISSING_PROVIDER_KEY,
  isExpiredKeyReason,
  isRefusedKey,
  readErrorCode,
  readProviderReason,
  unwrapGatewayError,
} from '~~/server/utils/voice-input/provider-errors'
import { loadDefaultModels } from '~~/server/utils/site/default-models'
import { recordVoiceInputLanguage } from '~~/server/utils/voice-input/language-stats'
import { readVoiceInputSettings } from '~~/server/utils/voice-input/settings'
import { runVoiceInputTranscription } from '~~/server/utils/voice-input/transcribe'
import { readVoiceInputWav } from '~~/server/utils/voice-input/wav'
import type {
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import {
  listKeyProviders,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import { isLimitReachedError } from '~~/server/utils/keys/usage-limit'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import {
  createKeyError,
  createMissingKeyError,
  readKeyOwnerType,
} from '~~/server/utils/keys/owner-copy'

const VOICE_INPUT_RATE_LIMIT = { window: 60, max: 40 }

const MULTIPART_OVERHEAD_BYTES = 8_192

type WaitUntilContext = {
  cloudflare?: {
    context?: {
      waitUntil?: (promise: Promise<unknown>) => void
    }
  }
}

function createProviderError(
  exception: unknown,
  providerName: string,
  keyOwner: KeyOwnerType,
) {
  if (exception instanceof Error && exception.name === 'TimeoutError') {
    return createError({
      message: 'Transcription took too long',
      status: 504,
      code: 'voice-input-provider-timeout',
      why: `${providerName} did not answer in time.`,
      fix: 'Try again, or dictate a shorter phrase.',
    })
  }

  const statusCode = APICallError.isInstance(exception)
    ? exception.statusCode
    : undefined
  const isKeyProblem = isRefusedKey(exception)
  const providerReason = readProviderReason(exception)
  const isExpiredKey = isExpiredKeyReason(providerReason)

  if (isKeyProblem && isExpiredKey) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} key has expired`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-input-key-expired',
      why: `${providerName} says this key expired or was revoked.`,
      fix: `Create a new key in the ${providerName} dashboard and replace `
        + 'the old one on the API Keys page.',
    })
  }

  if (
    statusCode === 402
    || (providerReason && NO_CREDIT_REASONS.has(providerReason))
  ) {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} account is out of credits`,
      status: PROVIDER_PAYMENT_STATUS,
      code: 'voice-input-no-credits',
      why: `${providerName} needs credits on your account to run this `
        + 'voice model.',
      fix: `Add credits in your ${providerName} account, or pick another `
        + 'voice model.',
    })
  }

  if (providerReason === CLOUDFLARE_MISSING_PROVIDER_KEY) {
    return createKeyError(keyOwner, {
      message: 'Your AI Gateway needs this provider\'s key',
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-input-gateway-key',
      why: 'Your Cloudflare AI Gateway requires a stored provider key for '
        + 'partner models, and none is stored for this one.',
      fix: 'Store the provider\'s key in your AI Gateway, use Cloudflare '
        + 'credits, or pick a Workers AI voice model.',
    })
  }

  if (isKeyProblem && providerReason === 'missing-scope') {
    return createKeyError(keyOwner, {
      message: `Your ${providerName} key cannot use speech-to-text`,
      status: PROVIDER_REFUSAL_STATUS,
      code: 'voice-input-key-scope',
      why: `${providerName} says this key has no permission for audio `
        + 'transcription. Restricted keys allow only the endpoints you pick.',
      fix: `In the ${providerName} dashboard, allow audio for this key `
        + '(Model capabilities), or save a key with full access.',
    })
  }

  return createKeyError(isKeyProblem ? keyOwner : 'user', {
    message: isKeyProblem
      ? `${providerName} refused your key`
      : 'The phrase could not be transcribed',
    status: isKeyProblem || statusCode === 429
      ? PROVIDER_REFUSAL_STATUS
      : 502,
    code: 'voice-input-provider-error',
    why: isKeyProblem
      ? `${providerName} answered ${statusCode} for the speech-to-text call.`
      : `${providerName} answered with an error${statusCode
        ? ` (${statusCode})`
        : ''}.`,
    fix: isKeyProblem
      ? `Check your ${providerName} key and its access to speech-to-text.`
      : 'Try again in a moment.',
  })
}

function getNoModelReason(
  savedModelId: string | null,
  keyProviders: Set<string>,
): string {
  if (savedModelId) {
    return 'The saved voice model has no key now or was retired.'
  }

  const hasDirectRoute = VOICE_INPUT_DIRECT_PROVIDER_IDS.some((route) => {
    return keyProviders.has(getVoiceInputRouteKeyProviderId(route))
  })

  return hasDirectRoute
    ? 'No voice model is saved, and more than one direct key can transcribe.'
    : 'No voice model is saved, and a gateway model is used only when '
      + 'picked.'
}

/**
 * Transcribes one dictated phrase with the user's own speech-to-text key.
 * Checks run in this order: session, flag, rate limit, legal consent, size,
 * the WAV itself, the voice model and its key, the voice transfer consent
 * for DeepSeek and Qwen (BES-608), then the provider. The audio
 * stays in memory for this request only. Nothing of the audio, the text or
 * the context is logged, cached or stored; the wide event carries counts,
 * the model and the cost, and the language is only counted in daily totals
 * with no ids (BES-23). A phrase of a voice chat needs that call to run and
 * adds its cost to it (BES-704).
 */
export default defineEventHandler(async (
  event,
): Promise<VoiceInputTranscriptionResponse> => {
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, 'voice-input', null)

  const logger = useRequestLogger(event)
  const userId = parseInt(session.user.id)
  const voiceLog: Record<string, unknown> = { outcome: 'started' }

  logger.set({ userId, attributes: { voiceInput: voiceLog } })

  const rateLimit = consumeMemoryRateLimit(
    `voice-input:${userId}`,
    VOICE_INPUT_RATE_LIMIT,
  )

  if (!rateLimit.allowed) {
    if (rateLimit.retryAfter !== null) {
      event.res.headers.set('Retry-After', String(rateLimit.retryAfter))
    }

    voiceLog.outcome = 'rate-limited'

    throw createError({
      message: 'Too many phrases in a short time',
      status: 429,
      code: 'voice-input-rate-limited',
      why: 'Voice input allows 40 phrases a minute.',
      fix: 'Wait a moment, then dictate again.',
    })
  }

  const db = useDb()

  const legalConsent = await readLegalConsent(userId, db)

  assertLegalConsent(legalConsent)

  const contentLength = Number(getRequestHeader(event, 'content-length'))

  if (
    Number.isFinite(contentLength)
    && contentLength > VOICE_INPUT_MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
  ) {
    voiceLog.outcome = 'too-large'

    throw createError({
      message: 'Recording is too large',
      status: 413,
      code: 'voice-input-too-large',
      why: 'A phrase can be at most 1.5 MiB.',
      fix: 'Dictate a shorter phrase.',
    })
  }

  let form: FormData

  try {
    form = await event.req.formData()
  } catch {
    throw createError({
      message: 'Invalid recording upload',
      status: 400,
      code: 'voice-input-invalid-upload',
      why: 'The request body is not valid multipart form data.',
    })
  }

  const audioField = form.get('audio')
  const metaField = form.get('meta')

  if (!(audioField instanceof Blob) || typeof metaField !== 'string') {
    throw createError({
      message: 'Invalid recording upload',
      status: 400,
      code: 'voice-input-invalid-upload',
      why: 'The form needs an "audio" file and a "meta" JSON field.',
    })
  }

  if (audioField.size > VOICE_INPUT_MAX_UPLOAD_BYTES) {
    voiceLog.outcome = 'too-large'

    throw createError({
      message: 'Recording is too large',
      status: 413,
      code: 'voice-input-too-large',
      why: 'A phrase can be at most 1.5 MiB.',
      fix: 'Dictate a shorter phrase.',
    })
  }

  let metaJson: unknown

  try {
    metaJson = JSON.parse(metaField)
  } catch {
    metaJson = null
  }

  const meta = voiceInputMetaSchema.safeParse(metaJson)

  if (!meta.success) {
    throw createError({
      message: 'Invalid recording upload',
      status: 400,
      code: 'voice-input-invalid-upload',
      why: meta.error.message,
    })
  }

  const audio = new Uint8Array(await audioField.arrayBuffer())
  const wav = readVoiceInputWav(audio)

  voiceLog.dictationId = meta.data.dictationId
  voiceLog.sequence = meta.data.sequence
  voiceLog.audioSeconds = wav.seconds
  voiceLog.audioBytes = audio.byteLength
  voiceLog.languageSource = meta.data.language ? 'hint' : 'auto'

  let organizationId: SpaceId
  let scope: KeyScope

  if (meta.data.voiceCallId) {
    voiceLog.outcome = 'call-ended'

    const call = await findRunningChainedCall(
      db,
      userId,
      meta.data.voiceCallId,
    )

    organizationId = call.organizationId
    scope = chainedCallKeyScope(call)
    voiceLog.outcome = 'started'
  } else {
    organizationId = await resolveRequestSpace(event, userId)
    scope = spaceKeyScope(userId, organizationId, 'dictation')
  }

  await requireFeature(event, 'voice-input', organizationId)

  const settings = await readVoiceInputSettings(db, userId)
  const keyProviders = await listKeyProviders({ db, scope })
  const entry = resolveVoiceInputModel(
    providers,
    settings.model,
    (route: VoiceInputRouteId) => {
      return keyProviders.has(getVoiceInputRouteKeyProviderId(route))
    },
    meta.data.modelId ?? (await loadDefaultModels(logger)).dictation,
  )

  if (!entry) {
    const hasVoiceRoute = VOICE_INPUT_ROUTE_IDS.some((route) => {
      return keyProviders.has(getVoiceInputRouteKeyProviderId(route))
    })

    if (hasVoiceRoute) {
      voiceLog.outcome = 'no-model'

      throw createError({
        message: 'Choose a voice model',
        status: 422,
        code: 'voice-input-no-model',
        why: getNoModelReason(settings.model, keyProviders),
        fix: 'Pick a voice model in the model picker or on Preferences.',
      })
    }

    voiceLog.outcome = 'no-key'

    throw createMissingKeyError(scope, { feature: 'Voice input' }, {
      message: 'Voice input needs a voice model',
      status: 422,
      code: 'voice-input-no-key',
      why: 'No key with a speech-to-text model is saved.',
      fix: 'Add a key with a voice model in Profile, API keys.',
    })
  }

  voiceLog.provider = entry.route
  voiceLog.model = entry.model.id

  if (isVoiceInputGatewayRoute(entry.route)) {
    voiceLog.gateway = entry.route
  }

  const isOtherModel = meta.data.modelId && meta.data.modelId !== entry.id

  if (isOtherModel && !meta.data.voiceCallId && !settings.model) {
    voiceLog.outcome = 'model-changed'

    throw createError({
      message: 'Your dictation model has changed',
      status: 409,
      code: 'voice-input-model-changed',
      why: 'The model that this page shows cannot be used any more.',
      fix: 'Reload the page, then dictate again.',
    })
  }

  if (isOtherModel && meta.data.voiceCallId) {
    voiceLog.outcome = 'model-changed'

    throw createError({
      message: 'Your dictation model has changed',
      status: 409,
      code: 'voice-chat-model-changed',
      why: 'It was changed in another tab or on another device.',
      fix: 'Reload the page, then start the voice chat again.',
    })
  }

  try {
    assertVoiceTransferConsent(
      legalConsent,
      getVoiceInputTransferProviderId(entry),
    )
  } catch (exception) {
    voiceLog.outcome = 'transfer-consent'

    throw exception
  }

  const isNoticeMissing = meta.data.voiceCallId
    && !settings.noticeAckProviders.includes(entry.route)

  if (isNoticeMissing) {
    voiceLog.outcome = 'notice-required'

    throw createError({
      message: 'Your dictation model has changed',
      status: 409,
      code: 'voice-chat-notice-required',
      why: 'The voice chat started with a model of another provider.',
      fix: 'Start the voice chat again.',
    })
  }

  const startedAt = Date.now()
  let result: Awaited<ReturnType<typeof runVoiceInputTranscription>>

  try {
    result = await runVoiceInputTranscription({
      scope,
      entry,
      audio,
      language: meta.data.language,
      context: meta.data.context,
    })
  } catch (exception) {
    const failure = unwrapGatewayError(exception)

    voiceLog.providerLatencyMs = Date.now() - startedAt
    voiceLog.outcome = 'error'
    voiceLog.errorCode = readErrorCode(failure)
    voiceLog.providerReason = readProviderReason(failure)

    if (
      exception instanceof Error
      && (exception as { status?: number }).status === 422
    ) {
      throw exception
    }

    if (isLimitReachedError(exception)) {
      voiceLog.outcome = 'limit-reached'

      throw exception
    }

    await recordKeyError({
      scope,
      provider: getVoiceInputRouteKeyProviderId(
        entry.route,
      ) as UsableKeyProviderId,
      model: entry.model.id,
    }, failure, db)

    throw createProviderError(
      failure,
      entry.providerName,
      await readKeyOwnerType(
        scope,
        getVoiceInputRouteKeyProviderId(entry.route) as UsableKeyProviderId,
      ),
    )
  }

  const characters = result.text.length
  const cost = computeVoiceInputCost(entry.model, wav.seconds, characters)

  Object.assign(voiceLog, {
    outcome: 'ok',
    providerLatencyMs: Date.now() - startedAt,
    providerSeconds: result.providerSeconds,
    inputAudioTokens: result.inputAudioTokens,
    outputTextTokens: result.outputTextTokens,
    providerCost: result.providerCost,
    characters,
    cost,
  })

  await recordKeyUsage({
    scope,
    provider: getVoiceInputRouteKeyProviderId(
      entry.route,
    ) as UsableKeyProviderId,
    model: entry.model.id,
    cost: result.providerCost ?? cost,
  }, db)

  const cloudflareContext = (event.context as WaitUntilContext | undefined)
    ?.cloudflare?.context

  recordVoiceInputLanguage(
    {
      language: result.language ?? meta.data.language ?? null,
      languageSource: meta.data.language ? 'hint' : 'auto',
      model: entry.model.id,
      provider: entry.route,
      seconds: wav.seconds,
      characters,
    },
    cloudflareContext?.waitUntil?.bind(cloudflareContext),
  )

  event.res.headers.set('Cache-Control', 'no-store')

  if (meta.data.voiceCallId) {
    try {
      await addVoiceCallCost(db, userId, meta.data.voiceCallId, cost)
    } catch (exception) {
      voiceLog.usageError = exceptionSummary(exception)
    }
  }

  return {
    text: result.text,
    usage: {
      model: entry.model.id,
      provider: entry.route,
      seconds: wav.seconds,
      characters,
      cost,
    },
  }
})
