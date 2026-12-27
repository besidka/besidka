import { READ_ALOUD_FEATURE_KEY } from '#shared/utils/read-aloud'
import { VOICE_CHAT_FEATURE_KEY } from '#shared/utils/voice-chat'
import { chainedSpeechSchema } from '#shared/utils/voice-chat-chained'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { requireFeature } from '~~/server/utils/features/guards'
import { assertGoogleDataRecipient } from '~~/server/utils/google/data-guard'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  createSpeech,
  createSpeechResponse,
  getReadAloudRecipient,
  openSpeechAccess,
} from '~~/server/utils/read-aloud/speech'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import {
  addVoiceCallCost,
  findRunningChainedCall,
} from '~~/server/utils/voice-chat/calls'
import { openVoiceChatRequest } from '~~/server/utils/voice-chat/route'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { spaceKeyScope, withoutKeyLimit } from '~~/server/utils/keys/resolver'

const SPEECHES_PER_MINUTE = 60

type DbClient = ReturnType<typeof useDb>

async function holdsGoogleData(
  db: DbClient,
  userId: number,
  chatId: string | null,
): Promise<boolean> {
  const chat = chatId
    ? await db.query.chats.findFirst({
      where: { id: chatId, userId, RAW: isInReachableSpace },
      columns: { googleDataAt: true },
      extras: chatMarkedOriginExtras(),
    })
    : null

  return chat ? chatHoldsGoogleData(chat) : false
}

/**
 * Speaks one text of a running call without a live voice model (BES-704),
 * with the read aloud model and the own key of the user. The page sends the
 * text, because an answer is spoken while it is still being written. The
 * text and the sound stay in memory for this request; the wide event holds
 * counts, the model and the cost. The cost goes to the call.
 */
export default defineEventHandler(async (event) => {
  const { db, userId, logger, voiceLog } = await openVoiceChatRequest(
    event,
    'speech',
    SPEECHES_PER_MINUTE,
  )

  const body = await readValidatedBody(event, chainedSpeechSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const legalConsent = await requireLegalConsent(userId)

  voiceLog.outcome = 'call-ended'

  const call = await findRunningChainedCall(
    db,
    userId,
    getDecodedRouterParams(event).id ?? '',
  )

  voiceLog.outcome = 'started'

  await requireFeature(event, VOICE_CHAT_FEATURE_KEY, call.organizationId)
  await requireFeature(event, READ_ALOUD_FEATURE_KEY, call.organizationId)

  const scope = withoutKeyLimit(
    spaceKeyScope(userId, call.organizationId, 'voice-chat'),
  )
  const access = await openSpeechAccess({
    db,
    scope,
    modelId: body.data.model,
    legalConsent,
    speechLog: voiceLog,
  })

  await assertGoogleDataRecipient({
    holdsGoogleData: await holdsGoogleData(db, userId, call.chatId),
    db,
    scope,
    recipient: getReadAloudRecipient(access.model),
    gatewaySafeguardsSent: false,
    site: 'voice-chat',
    isVoiceChat: true,
    logger,
  })

  const { audio, usage } = await createSpeech(access, body.data.text, voiceLog)

  try {
    await addVoiceCallCost(db, userId, call.id, usage.cost)
  } catch (exception) {
    voiceLog.usageError = exceptionSummary(exception)
  }

  return createSpeechResponse(audio, usage)
})
