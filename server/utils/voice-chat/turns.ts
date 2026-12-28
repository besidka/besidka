import { hasAwaitingApprovalToolPart } from '#shared/utils/tool-approval-parts'
import { canContinueToolRound } from '#shared/utils/tool-rounds'
import type { VoiceCallTurn } from '#shared/utils/voice-chat'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import { isChatGenerating } from '~~/server/utils/chats/generation-in-progress'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { touchProjectActivity } from '~~/server/utils/projects/activity'
import { markProjectsMemoryStale } from '~~/server/utils/projects/memory'
import { indexMessagesForSearch } from '~~/server/utils/search/index-writer'
import type { VoiceCallRow } from '~~/server/utils/voice-chat/calls'
import type { SpaceRow } from '~~/server/utils/spaces/filters'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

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

export function assertCallTakesTurns(call: VoiceCallRow): void {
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

export async function linkCallToChat(
  db: DbClient,
  call: VoiceCallRow,
  chat: SpaceRow,
): Promise<void> {
  if (call.chatId === chat.id) {
    return
  }

  const isFixed = call.chatId !== null
    || call.organizationId !== chat.organizationId
  const linked = isFixed
    ? undefined
    : await db.update(schema.voiceCalls)
      .set({ chatId: chat.id })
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

type NewMessage = Pick<
  typeof schema.messages.$inferInsert,
  | 'chatId'
  | 'role'
  | 'parts'
  | 'tools'
  | 'reasoning'
  | 'voiceCallId'
  | 'publicId'
>

/**
 * A row that is written only while `guard` holds at the moment the statement
 * runs. The values are encoded by the columns of the Drizzle table.
 */
function insertMessageWhile(db: DbClient, message: NewMessage, guard: SQL) {
  const { messages } = schema
  const now = new Date()
  const values = [
    [messages.createdAt, now],
    [messages.updatedAt, now],
    [messages.chatId, message.chatId],
    [messages.role, message.role],
    [messages.parts, message.parts],
    [messages.tools, message.tools],
    [messages.reasoning, message.reasoning],
    [messages.voiceCallId, message.voiceCallId],
    [messages.publicId, message.publicId],
  ] as const
  const columns = values.map(([column]) => sql.identifier(column.name))
  const parameters = values.map(([column, value]) => {
    return sql`${sql.param(value, column)}`
  })

  return db.run(sql`
    insert into ${messages} (${sql.join(columns, sql`, `)})
    select ${sql.join(parameters, sql`, `)}
    where ${guard}
  `)
}

/**
 * Appends the messages in one batch, each only while the message before it
 * is still the last one of the chat. So a question that arrives after
 * `lastMessageId` was read stops the whole batch and never ends up apart
 * from its reply. Returns the stored rows, none when something came between.
 */
async function appendMessages(
  db: DbClient,
  chatId: string,
  lastMessageId: string | null,
  rows: NewMessage[],
): Promise<{ id: string, publicId: string | null }[]> {
  const { messages } = schema
  const inChat = sql`${messages.chatId} = ${sql.param(chatId, messages.chatId)}`
  const lastPublicId = sql`(
    select ${messages.publicId} from ${messages}
    where ${inChat} order by ${messages.id} desc limit 1
  )`
  const lastId = sql`(select max(${messages.id}) from ${messages} where ${inChat})`
  const inserts = rows.map((row, index) => {
    const previous = rows[index - 1]
    const guard = previous
      ? sql`${lastPublicId} = ${previous.publicId}`
      : lastMessageId === null
        ? sql`${lastId} is null`
        : sql`${lastId} = ${sql.param(lastMessageId, messages.id)}`

    return insertMessageWhile(db, row, guard)
  })

  await db.batch(
    inserts as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
  )

  return await db.query.messages.findMany({
    where: {
      chatId,
      publicId: { in: rows.map(row => row.publicId!) },
    },
    columns: { id: true, publicId: true },
  })
}

/**
 * The end of the chat, where the turns go. Refuses while a reply there is
 * not finished: a reply that waits for approval or for its next tool round
 * can only go on while it is the last message.
 */
async function findLastMessage(db: DbClient, chatId: string) {
  const lastMessage = await db.query.messages.findFirst({
    where: { chatId },
    columns: { id: true, role: true, parts: true },
    orderBy: { id: 'desc' },
  })

  if (lastMessage?.role === 'user') {
    throw createTurnConflictError('The last message has no reply yet.')
  }

  if (hasAwaitingApprovalToolPart(lastMessage?.parts)) {
    throw createTurnConflictError('The last reply waits for an approval.')
  }

  if (canContinueToolRound(lastMessage?.parts)) {
    throw createTurnConflictError('The last reply has more tool rounds.')
  }

  return lastMessage
}

/**
 * Stores what the voice model answered on its own (greetings, thanks) as
 * ordinary user and assistant messages, so the chat model sees them on the
 * next question. A question that went to the chat model is stored by the
 * send route instead. The pairs go in one batch and only while no reply is
 * running, because the order of messages is the order of their ids. The
 * texts come from the browser, so they are saved as plain text parts and
 * marked with the call. They keep the tools and the reasoning level of the
 * last question, which a reopened chat continues with.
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
    where: { slug: input.chatSlug, userId, RAW: isInReachableSpace },
    columns: { id: true, projectId: true, organizationId: true },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  await linkCallToChat(db, call, chat)

  const newTurns = await findNewTurns(db, chat.id, input.turns)

  if (!newTurns.length) {
    return 0
  }

  if (await isChatGenerating(chat.id)) {
    throw createTurnConflictError('The chat model is still answering.')
  }

  const lastMessage = await findLastMessage(db, chat.id)
  const lastQuestion = await db.query.messages.findFirst({
    where: { chatId: chat.id, role: 'user' },
    columns: { tools: true, reasoning: true },
    orderBy: { id: 'desc' },
  })
  const shared = {
    chatId: chat.id,
    tools: lastQuestion?.tools ?? [],
    reasoning: lastQuestion?.reasoning ?? 'off',
    voiceCallId: call.id,
  }
  const rows = newTurns.flatMap((turn) => {
    return [
      {
        ...shared,
        role: 'user' as const,
        publicId: turn.userMessageId,
        parts: [{ type: 'text' as const, text: turn.userText }],
      },
      {
        ...shared,
        role: 'assistant' as const,
        publicId: turn.assistantMessageId,
        parts: [{ type: 'text' as const, text: turn.assistantText }],
      },
    ]
  })
  const stored = await appendMessages(
    db,
    chat.id,
    lastMessage?.id ?? null,
    rows,
  )

  if (stored.length < rows.length) {
    throw createTurnConflictError('A newer message has arrived.')
  }

  const messages = rows.map((row) => {
    return {
      id: stored.find(message => message.publicId === row.publicId)!.id,
      parts: row.parts,
    }
  })
  const activityAt = new Date()

  await db.update(schema.chats)
    .set({ activityAt })
    .where(eq(schema.chats.id, chat.id))
  await indexMessagesForSearch({
    db,
    userId,
    messages,
    logger,
    stage: 'voice-chat-turns',
  })

  if (chat.projectId) {
    await touchProjectActivity(db, userId, chat.projectId, activityAt)
    await markProjectsMemoryStale([chat.projectId], userId, db)
  }

  return newTurns.length
}
