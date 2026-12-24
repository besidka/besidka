import type { VoiceCallTurn } from '#shared/utils/voice-chat'
import { and, eq, isNull } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import { isChatGenerating } from '~~/server/utils/chats/generation-in-progress'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { markProjectsMemoryStale } from '~~/server/utils/projects/memory'
import { indexMessagesForSearch } from '~~/server/utils/search/index-writer'
import type { VoiceCallRow } from '~~/server/utils/voice-chat/calls'

type DbClient = ReturnType<typeof useDb>

export const VOICE_CALL_LATE_TURNS_SECONDS = 120

function createTurnConflictError(why: string) {
  return createError({
    message: 'The conversation could not be saved',
    status: 409,
    code: 'voice-chat-turns-conflict',
    why,
    fix: 'Send the same turns again in a moment.',
  })
}

function assertCallTakesTurns(call: VoiceCallRow): void {
  if (!call.endedAt) {
    return
  }

  const secondsSinceEnd = (Date.now() - call.endedAt.getTime()) / 1_000

  if (secondsSinceEnd > VOICE_CALL_LATE_TURNS_SECONDS) {
    throw createError({
      message: 'This voice call has ended',
      status: 410,
      code: 'voice-chat-call-ended',
    })
  }
}

async function linkCallToChat(
  db: DbClient,
  call: VoiceCallRow,
  chatId: string,
): Promise<void> {
  if (call.chatId === chatId) {
    return
  }

  const linked = call.chatId
    ? undefined
    : await db.update(schema.voiceCalls)
      .set({ chatId })
      .where(and(
        eq(schema.voiceCalls.id, call.id),
        isNull(schema.voiceCalls.chatId),
      ))
      .returning({ id: schema.voiceCalls.id })
      .get()

  if (!linked) {
    throw createError({
      message: 'This voice call belongs to another chat',
      status: 409,
      code: 'voice-chat-other-chat',
    })
  }
}

/**
 * The turns that are not stored yet. A retry sends the same message ids, so
 * a pair already in this chat is skipped; an id used anywhere else is
 * refused.
 */
async function findNewTurns(
  db: DbClient,
  chatId: string,
  turns: VoiceCallTurn[],
): Promise<VoiceCallTurn[]> {
  const messageIds = turns.flatMap((turn) => {
    return [turn.userMessageId, turn.assistantMessageId]
  })

  if (new Set(messageIds).size !== messageIds.length) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: 'A message id is used twice.',
    })
  }

  const stored = await db.query.messages.findMany({
    where: { publicId: { in: messageIds } },
    columns: { publicId: true, chatId: true },
  })

  if (stored.some(message => message.chatId !== chatId)) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: 'A message id is already in use.',
    })
  }

  const storedIds = new Set(stored.map(message => message.publicId))

  return turns.filter(turn => !storedIds.has(turn.userMessageId))
}

/**
 * Stores what the voice model answered on its own (greetings, thanks) as
 * ordinary user and assistant messages, so the chat model sees them on the
 * next question. A question that went to the chat model is stored by the
 * send route instead. The pairs go in one batch and only while no reply is
 * running, because the order of messages is the order of their ids. The
 * texts come from the browser, so they are saved as plain text parts and
 * marked with the call.
 */
export async function saveVoiceCallTurns(input: {
  db: DbClient
  userId: number
  call: VoiceCallRow
  chatSlug: string
  turns: VoiceCallTurn[]
  logger: LoggerLike
}): Promise<number> {
  const { db, userId, call, logger } = input

  assertCallTakesTurns(call)

  const chat = await db.query.chats.findFirst({
    where: { slug: input.chatSlug, userId },
    columns: { id: true, projectId: true },
    with: {
      messages: {
        columns: { role: true },
        orderBy: { id: 'desc' },
        limit: 1,
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  await linkCallToChat(db, call, chat.id)

  const newTurns = await findNewTurns(db, chat.id, input.turns)

  if (!newTurns.length) {
    return 0
  }

  if (await isChatGenerating(chat.id)) {
    throw createTurnConflictError('The chat model is still answering.')
  }

  if (chat.messages[0]?.role === 'user') {
    throw createTurnConflictError('The last message has no reply yet.')
  }

  const activityAt = new Date()
  const rows = newTurns.flatMap((turn) => {
    return [
      {
        role: 'user' as const,
        publicId: turn.userMessageId,
        parts: [{ type: 'text' as const, text: turn.userText }],
      },
      {
        role: 'assistant' as const,
        publicId: turn.assistantMessageId,
        parts: [{ type: 'text' as const, text: turn.assistantText }],
      },
    ]
  })
  const inserts = rows.map((row) => {
    return db.insert(schema.messages)
      .values({
        ...row,
        chatId: chat.id,
        voiceCallId: call.id,
      })
      .returning({ id: schema.messages.id })
  })
  const statements = [
    ...inserts,
    db.update(schema.chats)
      .set({ activityAt })
      .where(eq(schema.chats.id, chat.id)),
  ] as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]
  const results = await db.batch(statements)
  const messages = rows.flatMap((row, index) => {
    const inserted = (results[index] as { id: string }[])[0]

    return inserted ? [{ id: inserted.id, parts: row.parts }] : []
  })

  await indexMessagesForSearch({
    db,
    userId,
    messages,
    logger,
    stage: 'voice-chat-turns',
  })

  if (chat.projectId) {
    await db.update(schema.projects)
      .set({ activityAt })
      .where(eq(schema.projects.id, chat.projectId))

    await markProjectsMemoryStale([chat.projectId], userId, db)
  }

  return newTurns.length
}
