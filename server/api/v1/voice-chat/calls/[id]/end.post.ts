import type { VoiceCallEndResponse } from '#shared/types/voice-chat.d'
import { voiceCallEndSchema } from '#shared/utils/voice-chat'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  hangUpVoiceCall,
  saveVoiceCallUsage,
} from '~~/server/utils/voice-chat/calls'
import { listChatVoiceCalls } from '~~/server/utils/voice-chat/cost'
import {
  openVoiceChatRequest,
  readVoiceCallParam,
} from '~~/server/utils/voice-chat/route'

const ENDS_PER_MINUTE = 20

/**
 * Ends a call: stores the final seconds and the reason, then asks the
 * provider to close the session in case the browser could not. Safe to send
 * twice; the first reason stays.
 */
export default defineEventHandler(async (
  event,
): Promise<VoiceCallEndResponse> => {
  const { db, userId, logger, voiceLog } = await openVoiceChatRequest(
    event,
    'end',
    ENDS_PER_MINUTE,
  )
  const body = await readValidatedBody(event, voiceCallEndSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { reason, ...seconds } = body.data
  const call = await readVoiceCallParam(event, db, userId)
  const usage = await saveVoiceCallUsage(db, call, seconds, reason)

  if (!call.endedAt) {
    await hangUpVoiceCall(call, logger)
  }

  Object.assign(voiceLog, {
    outcome: 'ok',
    provider: call.provider,
    gateway: call.gateway,
    model: call.model,
    ...usage,
  })

  const chatCalls = call.chatId
    ? await listChatVoiceCalls(db, userId, call.chatId)
    : [usage]

  return {
    ...usage,
    chatCost: chatCalls.reduce((sum, entry) => sum + entry.cost, 0),
  }
})
