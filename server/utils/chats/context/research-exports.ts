import { and, eq, gt, isNull, ne } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { encodeArtifactId } from '~~/server/utils/artifacts/store'
import type {
  ChatContextMessage,
  ChatContextResearchExports,
} from '~~/server/utils/chats/context/sections'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * The documents and artifacts that the owner exported from the research
 * reports of a chat, by the id of the report message. An export adds no part
 * to the message, so that a shared chat and the model never see it. Only for
 * the owner's own view of the chat.
 */
export async function loadChatContextResearchExports(input: {
  db: ReturnType<typeof useDb>
  userId: number
  chatId: string
  messages: readonly ChatContextMessage[]
  includeArtifacts: boolean
}): Promise<Map<string, ChatContextResearchExports>> {
  const exports = new Map<string, ChatContextResearchExports>()
  const hasReport = input.messages.some((message) => {
    return message.parts.some((part) => {
      return (part as { type?: unknown } | null)?.type === 'data-research'
    })
  })

  if (!hasReport) {
    return exports
  }

  const [artifacts, documents] = await Promise.all([
    input.includeArtifacts
      ? input.db.select({
        id: schema.artifacts.id,
        messageId: schema.artifacts.originMessageId,
        title: schema.artifacts.title,
        kind: schema.artifacts.kind,
        version: schema.artifacts.currentVersion,
      })
        .from(schema.artifacts)
        .where(and(
          eq(schema.artifacts.userId, input.userId),
          isInReachableSpace(schema.artifacts),
          eq(schema.artifacts.originChatId, input.chatId),
          eq(schema.artifacts.createdVia, 'research'),
          gt(schema.artifacts.currentVersion, 0),
          isNull(schema.artifacts.takedownAt),
        ))
        .orderBy(schema.artifacts.id)
      : [],
    input.db.select({
      id: schema.documents.id,
      messageId: schema.documents.originMessagePublicId,
      title: schema.documents.title,
      format: schema.documents.format,
    })
      .from(schema.documents)
      .where(and(
        eq(schema.documents.userId, input.userId),
        isInReachableSpace(schema.documents),
        eq(schema.documents.originChatId, input.chatId),
        eq(schema.documents.createdVia, 'research'),
        ne(schema.documents.status, 'failed'),
      ))
      .orderBy(schema.documents.id),
  ])

  function getExports(messageId: string): ChatContextResearchExports {
    const existing = exports.get(messageId) ?? { artifacts: [], documents: [] }

    exports.set(messageId, existing)

    return existing
  }

  for (const { id, messageId, ...artifact } of artifacts) {
    if (messageId) {
      getExports(messageId).artifacts
        .push({ id: encodeArtifactId(id), ...artifact })
    }
  }

  for (const { messageId, title, ...document } of documents) {
    if (messageId) {
      getExports(messageId).documents.push({ ...document, title: title ?? '' })
    }
  }

  return exports
}
