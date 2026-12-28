import type { UIMessage } from 'ai'
import type { GoogleDataRecipient } from '#shared/utils/google-data-recipient'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VoiceCallRow } from '~~/server/utils/voice-chat/calls'
import {
  DEVICE_VOICE_ID,
  findDefaultModelOfVoice,
} from '#shared/utils/read-aloud'
import { findVoiceChatModel } from '#shared/utils/voice-chat'
import { readReadAloudRecipient } from '~~/server/utils/read-aloud/speech'
import { findVoiceCall } from '~~/server/utils/voice-chat/calls'
import {
  assertCallTakesTurns,
  linkCallToChat,
} from '~~/server/utils/voice-chat/turns'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceRow } from '~~/server/utils/spaces/filters'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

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
 * The same rule next to the question. At the end of a long system prompt
 * alone it was ignored in most first answers (review of #1602).
 */
export const SPOKEN_REPLY_REMINDER = [
  '[This is a voice call and your reply is read aloud. Answer in one short',
  'paragraph of plain sentences, about 80 words at most. No headings, lists,',
  'tables or code unless the user asked for them. For a broad question, give',
  'the main point and offer to go on. Do not mention this note.]',
].join(' ')

/** The ids of the user messages of a chat that were asked in a call. */
export function listSpokenQuestionIds(input: {
  messages: {
    id: string
    publicId: string | null
    role: string
    voiceCallId: string | null
  }[]
  spokenMessageId: string | null
}): Set<string> {
  const ids = input.messages
    .filter(message => message.role === 'user' && message.voiceCallId)
    .map(message => message.publicId ?? message.id)

  return new Set(
    input.spokenMessageId ? [...ids, input.spokenMessageId] : ids,
  )
}

/**
 * Adds the reminder to every spoken question, only for the model request.
 * Earlier questions keep it for the prompt cache of the provider: a question
 * that changes in the next request makes the user pay for the whole chat
 * again.
 */
export function withSpokenReplyReminders(
  messages: UIMessage[],
  spokenQuestionIds: ReadonlySet<string>,
): UIMessage[] {
  if (spokenQuestionIds.size === 0) {
    return messages
  }

  return messages.map((message) => {
    if (message.role !== 'user' || !spokenQuestionIds.has(message.id)) {
      return message
    }

    return {
      ...message,
      parts: [
        ...message.parts,
        { type: 'text' as const, text: SPOKEN_REPLY_REMINDER },
      ],
    }
  })
}

/**
 * The open call that a message of the send route belongs to. The mark only
 * changes the style of the reply, so a call that is closed or belongs to
 * another chat drops the mark and never the question.
 */
export async function resolveSendVoiceCall(input: {
  db: DbClient
  userId: number
  chat: SpaceRow
  voiceCallId: string | undefined
  logger: LoggerLike
}): Promise<VoiceCallRow | null> {
  const { db, userId, chat, voiceCallId, logger } = input

  if (!voiceCallId) {
    return null
  }

  try {
    const call = await findVoiceCall(db, userId, voiceCallId)

    assertCallTakesTurns(call)
    await linkCallToChat(db, call, chat)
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

/**
 * The call that a resumed reply is still read aloud in, or null. An answer
 * to a tool permission can come after the call has ended.
 */
export async function findOpenVoiceCall(
  db: DbClient,
  userId: number,
  voiceCallId: string | null | undefined,
): Promise<VoiceCallRow | null> {
  if (!voiceCallId) {
    return null
  }

  return await db.query.voiceCalls.findFirst({
    where: {
      id: voiceCallId,
      userId,
      endedAt: { isNull: true },
      RAW: isInReachableSpace,
    },
  }) ?? null
}

/**
 * The voice provider hears the whole reply, so the data guard checks it.
 * Null when the device itself speaks. A chained call always speaks with the
 * read aloud model that is saved now: the speech route refuses another one.
 * With nothing saved it is the model that the call started with, because the
 * default of the site can change during the call.
 */
export async function readVoiceCallRecipient(
  db: DbClient,
  call: Pick<
    VoiceCallRow,
    | 'userId'
    | 'organizationId'
    | 'provider'
    | 'gateway'
    | 'model'
    | 'voice'
  >,
): Promise<GoogleDataRecipient | null> {
  if (call.provider === 'chained') {
    return call.voice === DEVICE_VOICE_ID
      ? null
      : await readReadAloudRecipient(
        db,
        spaceKeyScope(call.userId, call.organizationId),
        findDefaultModelOfVoice(call.voice)?.id,
      )
  }

  return {
    providerId: call.provider,
    gatewayId: call.gateway,
    modelId: findVoiceChatModel(call.model)?.apiId ?? call.model,
  }
}
