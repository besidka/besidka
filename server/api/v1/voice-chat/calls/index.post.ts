import type { VoiceCallStartResponse } from '#shared/types/voice-chat.d'
import {
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  isChainedVoiceChatNext,
  resolveVoiceChatModel,
  resolveVoiceChatVoice,
  VOICE_CHAT_MAX_CALL_SECONDS,
  VOICE_CHAT_MAX_STANDBY_SECONDS,
  VOICE_CHAT_PROVIDER_NAMES,
  voiceCallStartSchema,
  VOICE_CHAT_FEATURE_KEY,
} from '#shared/utils/voice-chat'
import {
  CHAINED_VOICE_CHAT_ID,
  CHAINED_VOICE_CHAT_NAME,
  isChainedVoiceChatId,
} from '#shared/utils/voice-chat-chained'
import { READ_ALOUD_FEATURE_KEY } from '#shared/utils/read-aloud'
import { VOICE_INPUT_FEATURE_KEY } from '#shared/utils/voice-input'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { requireFeature } from '~~/server/utils/features/guards'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import {
  listKeyProviders,
  resolveKey,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import { recordKeyError } from '~~/server/utils/keys/usage'
import {
  attachVoiceCallSession,
  claimVoiceCall,
  closeOpenVoiceCalls,
  deleteVoiceCallClaim,
  hangUpVoiceCall,
} from '~~/server/utils/voice-chat/calls'
import { openChainedVoice } from '~~/server/utils/voice-chat/chained'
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
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { assertSpaceHasKeys } from '~~/server/utils/spaces/keys'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

const STARTS_PER_MINUTE = 10

type DbClient = ReturnType<typeof useDb>

async function readChatForCall(
  db: DbClient,
  userId: number,
  chatSlug: string,
) {
  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId, RAW: isInReachableSpace },
    columns: { id: true, organizationId: true, googleDataAt: true },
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

type ChatForCall = Awaited<ReturnType<typeof readChatForCall>>

function createModelChangedError() {
  return createError({
    message: 'Your voice chat model has changed',
    status: 409,
    code: 'voice-chat-model-changed',
    why: 'It was changed in another tab or on another device.',
    fix: 'Reload the page, then start the voice chat again.',
  })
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

async function replaceOpenCalls(
  db: DbClient,
  userId: number,
  voiceLog: Record<string, unknown>,
  logger: LoggerLike,
): Promise<void> {
  const replacedCalls = await closeOpenVoiceCalls(db, userId)

  for (const replacedCall of replacedCalls) {
    await hangUpVoiceCall(replacedCall, logger)
  }

  voiceLog.replacedCalls = replacedCalls.length
}

/**
 * Starts a call without a live voice model (BES-704): dictation, the chat
 * model and read aloud. No provider session opens here, so nothing costs
 * money until the user speaks. Each phrase and each spoken text is a request
 * of its own, which checks its key and adds its cost to this call.
 */
async function startChainedCall(input: {
  db: DbClient
  userId: number
  logger: LoggerLike
  voiceLog: Record<string, unknown>
  legalConsent: Awaited<ReturnType<typeof requireLegalConsent>>
  isNoticeAccepted: boolean
  dictationModelId?: string
  readAloudModelId?: string
  chat: ChatForCall | null
  organizationId: SpaceId
  scope: KeyScope
}): Promise<VoiceCallStartResponse> {
  const { chat, db, organizationId, scope, userId, logger, voiceLog } = input

  voiceLog.provider = 'chained'
  voiceLog.model = CHAINED_VOICE_CHAT_ID

  await assertSpaceHasKeys(scope)

  const voice = await openChainedVoice(input)

  if (voice.recipient) {
    await assertGoogleDataRecipient({
      holdsGoogleData: chat ? chatHoldsGoogleData(chat) : false,
      db,
      scope,
      recipient: voice.recipient,
      gatewaySafeguardsSent: false,
      site: 'voice-chat',
      isVoiceChat: true,
      logger,
    })
  }

  await replaceOpenCalls(db, userId, voiceLog, logger)

  const call = await claimVoiceCall(db, {
    userId,
    organizationId,
    chatId: chat?.id ?? null,
    model: { id: CHAINED_VOICE_CHAT_ID, provider: 'chained' },
    voice: voice.id,
  })

  if (!call) {
    voiceLog.outcome = 'conflict'

    throw createCallConflictError()
  }

  voiceLog.outcome = 'ok'

  return {
    call: {
      id: call.id,
      provider: 'chained',
      model: CHAINED_VOICE_CHAT_ID,
      modelName: CHAINED_VOICE_CHAT_NAME,
      voice: voice.id,
      voiceName: voice.name,
    },
    transport: { type: 'chained' },
    price: null,
    limits: {
      maxCallSeconds: VOICE_CHAT_MAX_CALL_SECONDS,
      maxStandbySeconds: VOICE_CHAT_MAX_STANDBY_SECONDS,
    },
  }
}

/**
 * Starts a two-way voice call (BES-702). Checks run in this order: same site,
 * session, flag, rate limit, body, legal consent, the chat and its owner or
 * the space of a new chat, the voice model and its key, the accepted provider
 * notice, the Google data guard. Then the row is claimed (one open call per
 * user), and only after that the provider creates the session that costs
 * money. The user's key never leaves the server; the audio goes straight
 * between the browser and the provider or gateway. The wide event holds counts
 * and codes, never the session description, the seed or the voice setting. A
 * call without a live voice model takes the way of `startChainedCall`.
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

  const legalConsent = await requireLegalConsent(userId)
  const settings = await readVoiceChatSettings(db, userId)
  const chat = body.data.chatSlug
    ? await readChatForCall(db, userId, body.data.chatSlug)
    : null
  const organizationId = chat
    ? chat.organizationId
    : await resolveRequestSpace(event, userId)

  await requireFeature(event, VOICE_CHAT_FEATURE_KEY, organizationId)

  const scope = spaceKeyScope(userId, organizationId, 'voice-chat')
  const keyProviders = await listKeyProviders({ db, scope })

  function hasKey(keyProviderId: string): boolean {
    return keyProviders.has(keyProviderId)
  }

  const isChained = isChainedVoiceChatNext(settings.model, hasKey)

  if (body.data.transport.type === 'chained') {
    await requireFeature(event, VOICE_INPUT_FEATURE_KEY, organizationId)
    await requireFeature(event, READ_ALOUD_FEATURE_KEY, organizationId)

    if (!isChained || !isChainedVoiceChatId(body.data.model)) {
      voiceLog.outcome = 'model-changed'

      throw createModelChangedError()
    }

    return await startChainedCall({
      db,
      userId,
      logger,
      voiceLog,
      legalConsent,
      isNoticeAccepted: settings.noticeAckProviders.includes('chained'),
      dictationModelId: body.data.transport.dictationModel,
      readAloudModelId: body.data.transport.readAloudModel,
      chat,
      organizationId,
      scope,
    })
  }

  const model = resolveVoiceChatModel(settings.model, hasKey, body.data.model)
  const route = model ? getVoiceChatRoute(model) : null
  const key = route
    ? await resolveKey({
      db,
      scope,
      provider: getVoiceChatKeyProviderId(route),
    })
    : null

  if (!model || !route || !key) {
    voiceLog.outcome = 'no-key'

    throw createMissingKeyError(scope, { feature: 'Voice chat' }, {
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

    throw createModelChangedError()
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

  await assertGoogleDataRecipient({
    holdsGoogleData: chat ? chatHoldsGoogleData(chat) : false,
    db,
    scope,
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

  voiceLog.seedMessages = seed.length

  const apiKey = await key.decrypt()

  await replaceOpenCalls(db, userId, voiceLog, logger)

  const call = await claimVoiceCall(db, {
    userId,
    organizationId,
    chatId: chat?.id ?? null,
    model,
    voice: voice.id,
    keyOwnerType: key.owner.type,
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
    await recordKeyError({
      scope,
      provider: getVoiceChatKeyProviderId(route),
      ownerType: key.owner.type,
      model: model.id,
    }, exception, db)

    throw createVoiceChatStartError(
      exception,
      model.providerName,
      key.owner.type,
    )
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
