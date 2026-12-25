import { and, asc, count, eq, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export interface ChatVoiceCalls {
  model: string
  provider: string
  calls: number
  seconds: number
  cost: number
}

/**
 * What the two-way voice calls of one chat cost, by voice model. It covers
 * the whole chat, also when only its newest messages are read, because a
 * call belongs to the chat and not to a message.
 */
export async function listChatVoiceCalls(
  db: DbClient,
  userId: number,
  chatId: string,
): Promise<ChatVoiceCalls[]> {
  const { voiceCalls } = schema

  return await db.select({
    model: voiceCalls.model,
    provider: voiceCalls.provider,
    calls: count(),
    seconds: sql<number>`
      SUM(${voiceCalls.activeSeconds} + ${voiceCalls.standbySeconds})
    `,
    cost: sql<number>`SUM(${voiceCalls.cost})`,
  })
    .from(voiceCalls)
    .where(and(
      eq(voiceCalls.chatId, chatId),
      eq(voiceCalls.userId, userId),
    ))
    .groupBy(voiceCalls.provider, voiceCalls.model)
    .orderBy(asc(voiceCalls.model))
}
