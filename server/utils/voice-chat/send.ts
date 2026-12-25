import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VoiceCallRow } from '~~/server/utils/voice-chat/calls'
import { findVoiceCall } from '~~/server/utils/voice-chat/calls'
import {
  assertCallTakesTurns,
  linkCallToChat,
} from '~~/server/utils/voice-chat/turns'

type DbClient = ReturnType<typeof useDb>

/**
 * Added to the instructions of the chat model when its reply will be spoken
 * (BES-702). The language and the facts stay as in a typed chat.
 */
export const SPOKEN_REPLY_INSTRUCTION = [
  'The user asked this by voice in a live call, and a voice reads your reply',
  'aloud. Start with the answer itself in one short sentence, then add only',
  'what the user needs, in about 80 words. Write whole sentences the way a',
  'person speaks, without headings, tables, lists, code or links, unless the',
  'user asks for them: those are only shown on the screen. The question is a',
  'speech transcript, so a word can be misheard: take the likely meaning.',
].join(' ')

/**
 * The open call that a message of the send route belongs to. The mark only
 * changes the style of the reply, so a call that is closed or belongs to
 * another chat drops the mark and never the question.
 */
export async function resolveSendVoiceCall(input: {
  db: DbClient
  userId: number
  chatId: string
  voiceCallId: string | undefined
  logger: LoggerLike
}): Promise<VoiceCallRow | null> {
  const { db, userId, chatId, voiceCallId, logger } = input

  if (!voiceCallId) {
    return null
  }

  try {
    const call = await findVoiceCall(db, userId, voiceCallId)

    assertCallTakesTurns(call)
    await linkCallToChat(db, call, chatId)
    logger.set({ attributes: { voiceChatSend: { outcome: 'marked' } } })

    return call
  } catch (exception) {
    const errorCode = exception instanceof Error && 'code' in exception
      ? String(exception.code)
      : 'unknown'

    logger.set({
      attributes: {
        voiceChatSend: { outcome: 'ignored', errorCode },
      },
    })

    return null
  }
}
