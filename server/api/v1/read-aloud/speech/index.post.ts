import { APICallError } from '@ai-sdk/provider'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import {
  computeReadAloudCost,
  getReadAloudPieces,
  getReadAloudRecipientId,
  isReadAloudGateway,
  READ_ALOUD_FEATURE_KEY,
  READ_ALOUD_PIECES_HEADER,
  READ_ALOUD_USAGE_HEADER,
  readAloudSpeechSchema,
  resolveReadAloudModel,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import { consumeMemoryRateLimit } from '~~/server/utils/auth-rate-limit'
import { assertNotCrossSiteRequest } from '~~/server/utils/cross-site-guard'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { requireFeature } from '~~/server/utils/features/guards'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import {
  assertProviderTransferConsent,
  requireLegalConsent,
} from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { measureSpeechSeconds } from '~~/server/utils/read-aloud/audio'
import {
  createReadAloudProviderError,
} from '~~/server/utils/read-aloud/errors'
import { readReadAloudSettings } from '~~/server/utils/read-aloud/settings'
import {
  READ_ALOUD_TIMEOUT_MS,
  readSpeechCredentials,
  synthesizeSpeech,
} from '~~/server/utils/read-aloud/synthesize'
import type { SpeechAudio } from '~~/server/utils/read-aloud/audio'
import { recordReadAloudUsage } from '~~/server/utils/read-aloud/usage'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import {
  readErrorCode,
  readProviderReason,
  unwrapGatewayError,
} from '~~/server/utils/voice-input/provider-errors'

type DbClient = ReturnType<typeof useDb>

const RATE_LIMIT = { window: 60, max: 60 }

async function readMessage(
  db: DbClient,
  userId: number,
  chatSlug: string,
  messageId: string,
) {
  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId },
    columns: { googleDataAt: true },
    extras: chatMarkedOriginExtras(),
    with: {
      messages: {
        columns: { id: true, publicId: true, role: true, parts: true },
      },
    },
  })
  const message = chat?.messages.find((candidate) => {
    return candidate.role === 'assistant'
      && (candidate.publicId === messageId || candidate.id === messageId)
  })

  if (!chat || !message) {
    throw createError({
      message: 'Reply not found',
      status: 404,
      code: 'read-aloud-not-found',
      fix: 'Reload the chat, then try again.',
    })
  }

  return { chat, message }
}

/** The provider whose data transfer needs its own consent, if any. */
function getTransferProviderId(model: ReadAloudModel): string | null {
  return model.route === 'deepseek' || model.route === 'qwen'
    ? model.route
    : null
}

/**
 * Reads one piece of a saved reply aloud with the user's own key (BES-704).
 * Checks run in this order: same site, session, flag, rate limit, body,
 * legal consent, the model and its key, the accepted notice, the transfer
 * consent for DeepSeek and Qwen, the chat and its owner, the Google data
 * guard. The text comes from the database, never from the request. The text
 * and the sound stay in memory for this request; the wide event holds
 * counts, the model and the cost.
 */
export default defineEventHandler(async (event) => {
  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, READ_ALOUD_FEATURE_KEY)

  const logger = useRequestLogger(event)
  const userId = parseInt(session.user.id)
  const speechLog: Record<string, unknown> = { outcome: 'started' }

  logger.set({ userId, attributes: { readAloud: speechLog } })

  const rateLimit = consumeMemoryRateLimit(`read-aloud:${userId}`, RATE_LIMIT)

  if (!rateLimit.allowed) {
    if (rateLimit.retryAfter !== null) {
      event.res.headers.set('Retry-After', String(rateLimit.retryAfter))
    }

    speechLog.outcome = 'rate-limited'

    throw createError({
      message: 'Too many requests in a short time',
      status: 429,
      code: 'read-aloud-rate-limited',
      fix: 'Wait a moment, then try again.',
    })
  }

  const body = await readValidatedBody(event, readAloudSpeechSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const legalConsent = await requireLegalConsent(userId)
  const db = useDb()
  const settings = await readReadAloudSettings(db, userId)
  const savedKeys = await db.query.keys.findMany({
    where: { userId },
    columns: { provider: true },
  })
  const model = resolveReadAloudModel(settings.model, (keyProviderId) => {
    return savedKeys.some(key => key.provider === keyProviderId)
  })

  if (model && model.id !== body.data.model) {
    speechLog.outcome = 'model-changed'

    throw createError({
      message: 'Your read aloud model has changed',
      status: 409,
      code: 'read-aloud-model-changed',
      why: 'It was changed in another tab or on another device.',
      fix: 'Reload the page, then try again.',
    })
  }

  const credentials = model ? await readSpeechCredentials(userId, model) : null

  if (!model || !credentials) {
    speechLog.outcome = 'no-key'

    throw createError({
      message: 'This voice needs a provider key',
      status: 422,
      code: 'read-aloud-no-key',
      why: 'No key for the picked read aloud model is saved.',
      fix: 'Add the key in Profile, API keys, or pick another read aloud '
        + 'model in Preferences.',
    })
  }

  speechLog.route = model.route
  speechLog.model = model.id
  speechLog.piece = body.data.piece

  if (!settings.noticeAckRecipients.includes(getReadAloudRecipientId(model))) {
    speechLog.outcome = 'notice-required'

    throw createError({
      message: 'Accept the read aloud notice first',
      status: 409,
      code: 'read-aloud-notice-required',
      why: 'The text of the reply goes to the voice provider.',
      fix: 'Read the notice and press Continue.',
    })
  }

  assertProviderTransferConsent(legalConsent, getTransferProviderId(model))

  const { chat, message } = await readMessage(
    db,
    userId,
    body.data.chatSlug,
    body.data.messageId,
  )

  await assertGoogleDataRecipient({
    holdsGoogleData: chatHoldsGoogleData(chat),
    db,
    userId,
    recipient: {
      providerId: model.route,
      gatewayId: isReadAloudGateway(model.route) ? model.route : null,
      modelId: model.apiId,
    },
    gatewaySafeguardsSent: false,
    site: 'read-aloud',
    isReadAloud: true,
    logger,
  })

  const pieces = getReadAloudPieces(message.parts)
  const text = pieces[body.data.piece]

  speechLog.pieces = pieces.length

  if (!text) {
    speechLog.outcome = 'nothing-to-read'

    throw createError({
      message: 'There is nothing to read here',
      status: 404,
      code: 'read-aloud-nothing-to-read',
      why: 'This reply has no more text, only code, tables or files.',
    })
  }

  const voice = resolveReadAloudVoice(model, settings)
  const startedAt = Date.now()
  let audio: SpeechAudio

  try {
    audio = await synthesizeSpeech(credentials, {
      model,
      voice,
      text,
      abortSignal: AbortSignal.timeout(READ_ALOUD_TIMEOUT_MS),
    })
  } catch (exception) {
    const failure = unwrapGatewayError(exception)

    speechLog.outcome = 'error'
    speechLog.providerLatencyMs = Date.now() - startedAt
    speechLog.errorCode = readErrorCode(failure)
    speechLog.providerReason = readProviderReason(failure)

    if (!APICallError.isInstance(failure)) {
      speechLog.exception = exceptionSummary(failure)
    }

    throw createReadAloudProviderError(failure, model.providerName)
  }

  const seconds = Math.round(measureSpeechSeconds(audio) * 10) / 10
  const usage = {
    model: model.id,
    route: model.route,
    characters: text.length,
    seconds,
    requests: 1,
    cost: computeReadAloudCost(model, text, seconds),
  }

  Object.assign(speechLog, {
    outcome: 'ok',
    providerLatencyMs: Date.now() - startedAt,
    characters: usage.characters,
    seconds,
    audioBytes: audio.bytes.length,
    cost: usage.cost,
  })

  try {
    await recordReadAloudUsage(db, message.id, usage)
  } catch (exception) {
    speechLog.usageError = exceptionSummary(exception)
  }

  return new Response(audio.bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      'Content-Type': audio.mediaType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      [READ_ALOUD_PIECES_HEADER]: String(pieces.length),
      [READ_ALOUD_USAGE_HEADER]: JSON.stringify(usage),
    },
  })
})
