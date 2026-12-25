import type { VoiceCallStartResponse } from '#shared/types/voice-chat.d'
import {
  resolveVoiceChatModel,
  resolveVoiceChatVoice,
  VOICE_CHAT_MAX_CALL_SECONDS,
  VOICE_CHAT_MAX_STANDBY_SECONDS,
  VOICE_CHAT_PROVIDER_IDS,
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
import { createOpenAiLiveSession } from '~~/server/utils/voice-chat/openai-live'
import {
  createVoiceChatStartError,
  readVoiceChatErrorCode,
} from '~~/server/utils/voice-chat/provider-errors'
import { openVoiceChatRequest } from '~~/server/utils/voice-chat/route'
import { buildVoiceChatSeed } from '~~/server/utils/voice-chat/seed'
import { readVoiceChatSettings } from '~~/server/utils/voice-chat/settings'
import { readVoiceInputSettings } from '~~/server/utils/voice-input/settings'

const STARTS_PER_MINUTE = 30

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
 * and the provider. The wide event holds counts and codes, never the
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
    where: { userId, provider: { in: [...VOICE_CHAT_PROVIDER_IDS] } },
    columns: { provider: true },
  })
  const model = resolveVoiceChatModel(settings.model, (provider) => {
    return savedKeys.some(key => key.provider === provider)
  })
  const apiKey = model
    ? await getDecryptedProviderKey(userId, model.provider)
    : null

  if (!model || !apiKey) {
    voiceLog.outcome = 'no-key'

    throw createError({
      message: 'Voice chat needs an OpenAI key',
      status: 422,
      code: 'voice-chat-no-key',
      why: 'No key with a two-way voice model is saved.',
      fix: 'Add an OpenAI key in Profile, API keys.',
    })
  }

  voiceLog.provider = model.provider
  voiceLog.model = model.id

  if (!settings.noticeAckProviders.includes(model.provider)) {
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
    recipient: { providerId: model.provider, modelId: model.id },
    gatewaySafeguardsSent: false,
    site: 'voice-chat',
    logger,
  })

  const voiceInputSettings = await readVoiceInputSettings(db, userId)
  const sampleVoice = model.voices.find((candidate) => {
    return candidate.id === body.data.sampleVoice
  })
  const voice = sampleVoice ?? resolveVoiceChatVoice(model, settings)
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
  let session: Awaited<ReturnType<typeof createOpenAiLiveSession>>

  try {
    session = await createOpenAiLiveSession({
      apiKey,
      model: model.id,
      voice: voice.id,
      instructions: sampleVoice
        ? 'You are a voice actor in a recording studio. Say only the lines '
        + 'you are given, exactly and word for word, warmly and at a natural '
        + 'pace, with the native pronunciation of the language of the line. '
        + 'Say each line once. Never add a word, never greet, never comment '
        + 'and never delegate.'
        : buildVoiceChatInstructions({
          language: voiceInputSettings.language,
          presentation: voice.presentation,
        }),
      seed,
      sdp: body.data.transport.sdp,
    })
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
    transport: { type: 'webrtc', sdp: session.sdp },
    price: model.price,
    limits: {
      maxCallSeconds: VOICE_CHAT_MAX_CALL_SECONDS,
      maxStandbySeconds: VOICE_CHAT_MAX_STANDBY_SECONDS,
    },
  }
})
