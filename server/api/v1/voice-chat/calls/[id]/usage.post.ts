import type { VoiceCallUsageResponse } from '#shared/types/voice-chat.d'
import { voiceCallUsageSchema } from '#shared/utils/voice-chat'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { saveVoiceCallUsage } from '~~/server/utils/voice-chat/calls'
import {
  openVoiceChatRequest,
  readVoiceCallParam,
} from '~~/server/utils/voice-chat/route'

const REPORTS_PER_MINUTE = 20

/**
 * The seconds of a running call, reported by the browser from the
 * provider's own usage events, so a crash loses at most the last interval.
 */
export default defineEventHandler(async (
  event,
): Promise<VoiceCallUsageResponse> => {
  const { db, userId, voiceLog } = await openVoiceChatRequest(
    event,
    'usage',
    REPORTS_PER_MINUTE,
  )
  const body = await readValidatedBody(event, voiceCallUsageSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const call = await readVoiceCallParam(event, db, userId)
  const usage = await saveVoiceCallUsage(db, call, body.data)

  Object.assign(voiceLog, {
    outcome: 'ok',
    provider: call.provider,
    gateway: call.gateway,
    model: call.model,
    ...usage,
  })

  return usage
})
