import type { VoiceCallStartResponse } from '#shared/types/voice-chat.d'
import {
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  resolveVoiceChatModel,
  resolveVoiceChatVoice,
  VOICE_CHAT_MAX_CALL_SECONDS,
  VOICE_CHAT_MAX_STANDBY_SECONDS,
  VOICE_CHAT_PROVIDER_NAMES,
  voiceCallStartSchema,
} from '#shared/utils/voice-chat'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { getDecryptedProviderKey } from '~~/server/utils/research/keys'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import {
  attachVoiceCallSession,
  claimVoiceCall,
  closeOpenVoiceCalls,
  deleteVoiceCallClaim,
  hangUpVoiceCall,
} from '~~/server/utils/voice-chat/calls'
import { buildVoiceChatInstructions } from '~~/server/utils/voice-chat/instructions'
import {
  createVoiceChatStartError,
  readVoiceChatErrorCode,
} from '~~/server/utils/voice-chat/provider-errors'
import { openVoiceChatRequest } from '~~/server/utils/voice-chat/route'
import { buildVoiceChatSeed } from '~~/server/utils/voice-chat/seed'
import { createVoiceSession } from '~~/server/utils/voice-chat/sessions'
import { readVoiceChatSettings } from '~~/server/utils/voice-chat/settings'
import { readVoiceInputSettings } from '~~/server/utils/voice-input/settings'

const STARTS_PER_MINUTE = 10

type DbClient = ReturnType<typeof useDb>

async function readChatForCall(
  db: DbClient,
  userId: number,
  chatSlug: string,
) {
  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId },
    columns: { id: true, googleDataAt: true },
    extras: chatMarkedOriginExtras(),
    with: {
      messages: {
        columns: { role: true, parts: true },
        orderBy: { id: 'asc' },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  return chat
}

function createCallConflictError() {
  return createError({
    message: 'Another voice chat is starting',
    status: 409,
    code: 'voice-chat-call-conflict',
    why: 'Only one voice chat can run at a time.',
    fix: 'Close the other one, then try again.',
  })
}

/**
 * Starts a two-way voice call (BES-702). Checks run in this order: same
 * site, session, flag, rate limit, body, legal consent, the voice model and
 * its key, the accepted provider notice, the chat and its owner, the Google
 * data guard. Then the row is claimed (one open call per user), and only
 * after that the provider creates the session that costs money. The user's
 * key never leaves the server; the audio goes straight between the browser
 * and the provider or gateway. The wide event holds counts and codes, never the
 * session description, the seed or the voice setting.
 */
export default defineEventHandler(async (
  event,
): Promise<VoiceCallStartResponse> => {
  const { db, userId, logger, voiceLog } = await openVoiceChatRequest(
    event,
    'start',
    STARTS_PER_MINUTE,
  )
  const body = await readValidatedBody(event, voiceCallStartSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  await requireLegalConsent(userId)

  const settings = await readVoiceChatSettings(db, userId)
  const savedKeys = await db.query.keys.findMany({
    where: { userId },
    columns: { provider: true },
  })
  const model = resolveVoiceChatModel(settings.model, (keyProviderId) => {
    return savedKeys.some(key => key.provider === keyProviderId)
  })
  const route = model ? getVoiceChatRoute(model) : null
  const apiKey = route
    ? await getDecryptedProviderKey(userId, getVoiceChatKeyProviderId(route))
    : null

  if (!model || !route || !apiKey) {
    voiceLog.outcome = 'no-key'

    throw createError({
      message: 'Voice chat needs a provider key',
      status: 422,
      code: 'voice-chat-no-key',
      why: 'No key with a two-way voice model is saved.',
      fix: `Add a key of ${VOICE_CHAT_PROVIDER_NAMES} in Profile, API keys, `
        + 'or pick another voice model in Preferences.',
    })
  }

  voiceLog.provider = model.provider
  voiceLog.gateway = model.gateway ?? null
  voiceLog.model = model.id

  const isSameModel = model.id === body.data.model
    && model.transport === body.data.transport.type

  if (!isSameModel) {
    voiceLog.outcome = 'model-changed'

    throw createError({
      message: 'Your voice chat model has changed',
      status: 409,
      code: 'voice-chat-model-changed',
      why: 'It was changed in another tab or on another device.',
      fix: 'Reload the page, then start the voice chat again.',
    })
  }

  if (!settings.noticeAckProviders.includes(route)) {
    voiceLog.outcome = 'notice-required'

    throw createError({
      message: 'Accept the voice notice first',
      status: 409,
      code: 'voice-chat-notice-required',
      why: 'Your voice and the text of this chat go to the voice provider.',
      fix: 'Read the notice and press Continue.',
    })
  }

  const chat = body.data.chatSlug
    ? await readChatForCall(db, userId, body.data.chatSlug)
    : null

  await assertGoogleDataRecipient({
    holdsGoogleData: chat ? chatHoldsGoogleData(chat) : false,
    db,
    userId,
    recipient: {
      providerId: model.provider,
      gatewayId: model.gateway,
      modelId: model.apiId,
    },
    gatewaySafeguardsSent: false,
    site: 'voice-chat',
    isVoiceChat: true,
    logger,
  })

  const voiceInputSettings = await readVoiceInputSettings(db, userId)
  const voice = resolveVoiceChatVoice(model, settings)
  const seed = buildVoiceChatSeed(chat?.messages ?? [])
  const replacedCalls = await closeOpenVoiceCalls(db, userId)

  for (const replacedCall of replacedCalls) {
    await hangUpVoiceCall(replacedCall, logger)
  }

  voiceLog.seedMessages = seed.length
  voiceLog.replacedCalls = replacedCalls.length

  const call = await claimVoiceCall(db, {
    userId,
    chatId: chat?.id ?? null,
    model,
    voice: voice.id,
  })

  if (!call) {
    voiceLog.outcome = 'conflict'

    throw createCallConflictError()
  }

  const startedAt = Date.now()
  let session: Awaited<ReturnType<typeof createVoiceSession>>

  try {
    session = await createVoiceSession(route, {
      apiKey,
      model: model.apiId,
      voice: voice.id,
      instructions: buildVoiceChatInstructions({
        provider: model.provider,
        language: voiceInputSettings.language,
        presentation: voice.presentation,
      }),
      seed,
      language: voiceInputSettings.language,
    }, body.data.transport)
  } catch (exception) {
    voiceLog.outcome = 'error'
    voiceLog.errorCode = readVoiceChatErrorCode(exception)
    voiceLog.providerReason = (exception as { reason?: string }).reason ?? null
    voiceLog.providerLatencyMs = Date.now() - startedAt

    await deleteVoiceCallClaim(db, call)

    throw createVoiceChatStartError(exception, model.providerName)
  }

  voiceLog.providerLatencyMs = Date.now() - startedAt

  let isAttached = false

  try {
    isAttached = await attachVoiceCallSession(db, call, session.sessionId)
  } finally {
    if (!isAttached) {
      await hangUpVoiceCall(
        { ...call, providerSessionId: session.sessionId },
        logger,
      )
    }
  }

  if (!isAttached) {
    voiceLog.outcome = 'conflict'

    throw createCallConflictError()
  }

  voiceLog.outcome = 'ok'

  return {
    call: {
      id: call.id,
      provider: model.provider,
      model: model.id,
      modelName: model.name,
      voice: voice.id,
      voiceName: voice.name,
    },
    transport: session.answer,
    price: model.price,
    limits: {
      maxCallSeconds: VOICE_CHAT_MAX_CALL_SECONDS,
      maxStandbySeconds: VOICE_CHAT_MAX_STANDBY_SECONDS,
    },
  }
})
