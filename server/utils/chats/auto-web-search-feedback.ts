import { and, eq, inArray } from 'drizzle-orm'
import type { UIMessage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type {
  AutoWebSearchFeedbackVerdict,
} from '#shared/utils/auto-web-search'
import {
  canObserveWebSearch,
  didMessageSearchTheWeb,
  isAutoWebSearchOutcome,
} from '#shared/utils/auto-web-search'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

const CHAT_ID_BATCH = 90

export interface AutoWebSearchFeedbackMessage {
  parts: UIMessage['parts']
  usage: MessageUsage | null
}

export type AutoWebSearchFeedbackRow
  = typeof schema.autoWebSearchFeedback.$inferInsert

/**
 * The row for one answer to "Should it have searched?", built only from the
 * reply's stored usage and parts: the outcome, whether a search ran, the
 * score, provider, model and search provider. `null` when the reply has no
 * Auto outcome, so the button cannot be used on any other reply. Never
 * copies text.
 */
export function buildAutoWebSearchFeedbackRow(input: {
  userId: number
  chatId: string
  messageId: string
  verdict: AutoWebSearchFeedbackVerdict
  message: AutoWebSearchFeedbackMessage
}): AutoWebSearchFeedbackRow | null {
  const usage = input.message.usage
  const outcome = usage?.autoWebSearch

  if (!usage || !isAutoWebSearchOutcome(outcome)) {
    return null
  }

  const searched = didMessageSearchTheWeb(
    input.message.parts,
    usage.searchUnits,
  )
    ? 'true'
    : canObserveWebSearch(usage.provider) ? 'false' : 'unknown'

  return {
    userId: input.userId,
    chatId: input.chatId,
    messageId: input.messageId,
    verdict: input.verdict,
    outcome,
    searched,
    score: usage.autoWebSearchScore ?? null,
    provider: usage.provider ?? null,
    model: usage.model ?? null,
    searchProvider: usage.searchProvider
      ?? usage.autoWebSearchProvider
      ?? null,
  }
}

export async function saveAutoWebSearchFeedback(
  db: DbClient,
  row: AutoWebSearchFeedbackRow,
): Promise<void> {
  await db.insert(schema.autoWebSearchFeedback)
    .values(row)
    .onConflictDoUpdate({
      target: [
        schema.autoWebSearchFeedback.userId,
        schema.autoWebSearchFeedback.messageId,
      ],
      set: {
        verdict: row.verdict,
        updatedAt: new Date(),
      },
    })
}

export async function removeAutoWebSearchFeedback(
  db: DbClient,
  userId: number,
  messageId: string,
): Promise<void> {
  await db.delete(schema.autoWebSearchFeedback).where(and(
    eq(schema.autoWebSearchFeedback.userId, userId),
    eq(schema.autoWebSearchFeedback.messageId, messageId),
  ))
}

/**
 * Deletes the answers of deleted chats. Called by the chat deletion hooks;
 * one statement per call, so a bulk delete stays within D1's bound
 * parameter limit through `CHAT_ID_BATCH`.
 */
export async function deleteAutoWebSearchFeedbackForChats(
  db: DbClient,
  userId: number,
  chatIds: readonly string[],
): Promise<void> {
  for (let start = 0; start < chatIds.length; start += CHAT_ID_BATCH) {
    const batch = chatIds.slice(start, start + CHAT_ID_BATCH)

    await db.delete(schema.autoWebSearchFeedback).where(and(
      eq(schema.autoWebSearchFeedback.userId, userId),
      inArray(schema.autoWebSearchFeedback.chatId, batch),
    ))
  }
}

export async function deleteAutoWebSearchFeedbackForUser(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.delete(schema.autoWebSearchFeedback)
    .where(eq(schema.autoWebSearchFeedback.userId, userId))
}
