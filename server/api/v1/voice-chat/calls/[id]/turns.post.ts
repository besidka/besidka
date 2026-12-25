import type { VoiceCallTurnsResponse } from '#shared/types/voice-chat.d'
import { voiceCallTurnsSchema } from '#shared/utils/voice-chat'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  openVoiceChatRequest,
  readVoiceCallParam,
} from '~~/server/utils/voice-chat/route'
import { saveVoiceCallTurns } from '~~/server/utils/voice-chat/turns'

const SAVES_PER_MINUTE = 60

/**
 * Saves the turns that the voice model answered on its own, such as a
 * greeting, as messages of the chat. Safe to send twice. The wide event
 * holds only the number of turns, never their text.
 */
export default defineEventHandler(async (
  event,
): Promise<VoiceCallTurnsResponse> => {
  const { db, userId, logger, voiceLog } = await openVoiceChatRequest(
    event,
    'turns',
    SAVES_PER_MINUTE,
  )
  const body = await readValidatedBody(event, voiceCallTurnsSchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  await requireLegalConsent(userId)

  const call = await readVoiceCallParam(event, db, userId)
  const saved = await saveVoiceCallTurns({
    db,
    userId,
    call,
    chatSlug: body.data.chatSlug,
    turns: body.data.turns,
    logger,
  })

  Object.assign(voiceLog, {
    outcome: 'ok',
    turns: body.data.turns.length,
    saved,
  })

  return { saved }
})
