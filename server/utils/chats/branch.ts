import type { BatchItem } from 'drizzle-orm/batch'
import type { UIMessage } from 'ai'
import { eq } from 'drizzle-orm'
import { createError } from 'evlog'
import { TOOL_BUDGET_PART_TYPE } from '#shared/utils/tool-rounds'
import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import { CONNECTOR_IMAGE_PART_TYPE } from '#shared/utils/connector-image-parts'
import { GOOGLE_TOOLS_WITHHELD_PART_TYPE } from '#shared/utils/google-tools-withheld'
import { OMITTED_CONTEXT_FILES_PART_TYPE } from '#shared/utils/model-context-omissions'
import { KNOWLEDGE_NOTICE_PART_TYPE } from '#shared/utils/knowledge-notice'
import {
  buildConnectorUsedMarkerPart,
  CONNECTORS_NOTICE_PART_TYPE,
  isConnectorUsagePart,
} from '#shared/utils/connectors-parts'
import {
  TOOL_APPROVAL_DATA_PART_TYPE,
  TOOL_GRANT_DATA_PART_TYPE,
  isToolApprovalPart,
} from '#shared/utils/tool-approval-parts'
import * as schema from '~~/server/db/schema'
import { refreshProjectActivityAt } from '~~/server/utils/projects/activity'
import { markProjectsMemoryStale } from '~~/server/utils/projects/memory'
import { chatHoldsGoogleData } from '~~/server/utils/tool-approval/google'
import {
  indexMessagesForSearch,
  type SearchIndexLogger,
} from '~~/server/utils/search/index-writer'
import { toOpenProjectId } from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const MESSAGE_BATCH_SIZE = 50

type BranchMessageValues = Omit<typeof schema.messages.$inferInsert, 'chatId'>

export function buildBranchTitle(sourceTitle: string | null): string {
  return sourceTitle
    ? `Branch: ${sourceTitle.replace(/Branch: /g, '')}`
    : 'Branch'
}

export async function insertBranchedMessages(
  db: ReturnType<typeof useDb>,
  chatId: string,
  messages: BranchMessageValues[],
  userId: number,
  logger?: SearchIndexLogger,
): Promise<void> {
  const keptMessages = messages
    .filter(message => !isApprovalOnlyMessage(message.parts))
    .map((message) => {
      return {
        ...message,
        parts: stripToolPartsFromBranchedMessage(message.parts),
      }
    })

  for (
    let offset = 0;
    offset < keptMessages.length;
    offset += MESSAGE_BATCH_SIZE
  ) {
    const chunk = keptMessages.slice(offset, offset + MESSAGE_BATCH_SIZE)
    const inserts = chunk.map((message) => {
      return db
        .insert(schema.messages)
        .values({
          chatId,
          ...message,
        })
    }) as unknown as [BatchItem<'sqlite'>]

    await db.batch(inserts)
  }

  if (!keptMessages.length) {
    return
  }

  const insertedMessages = await db.select({
    id: schema.messages.id,
    parts: schema.messages.parts,
  })
    .from(schema.messages)
    .where(eq(schema.messages.chatId, chatId))

  await indexMessagesForSearch({
    db,
    userId,
    messages: insertedMessages,
    logger,
    stage: 'branch-insert',
  })
}

export function stripToolPartsFromBranchedMessage(
  parts: unknown,
): UIMessage['parts'] {
  if (!Array.isArray(parts)) {
    return []
  }

  const keptParts = parts.filter(isNonToolMessagePart)

  if (!parts.some(isConnectorUsagePart)) {
    return keptParts
  }

  return [
    ...keptParts,
    buildConnectorUsedMarkerPart() as UIMessage['parts'][number],
  ]
}

function isNonToolMessagePart(
  part: unknown,
): part is UIMessage['parts'][number] {
  if (typeof part !== 'object' || part === null || !('type' in part)) {
    return false
  }

  const type = part.type

  return typeof type === 'string'
    && type !== 'dynamic-tool'
    && type !== CONNECTORS_NOTICE_PART_TYPE
    && type !== CONNECTOR_IMAGE_PART_TYPE
    && type !== TOOL_APPROVAL_DATA_PART_TYPE
    && type !== TOOL_GRANT_DATA_PART_TYPE
    && type !== TOOL_BUDGET_PART_TYPE
    && type !== GOOGLE_TOOLS_WITHHELD_PART_TYPE
    && type !== OMITTED_CONTEXT_FILES_PART_TYPE
    && type !== KNOWLEDGE_NOTICE_PART_TYPE
    && !type.startsWith('tool-')
}

/**
 * A message that held a call waiting for approval and nothing a branch
 * keeps once the tool parts are stripped. A branch never inherits a pending
 * approval, so such a message is left out instead of copied empty.
 */
export function isApprovalOnlyMessage(parts: unknown): boolean {
  if (!Array.isArray(parts) || !parts.some(isToolApprovalPart)) {
    return false
  }

  return stripToolPartsFromBranchedMessage(parts).every((part) => {
    return part.type === 'step-start'
  })
}

/**
 * The `google_data_at` a branch starts with: the source chat's flag, or now
 * when the copied messages still hold a Google result (a chat from before
 * the flag). A branch strips tool parts, so without this the copy would
 * lose the mark that keeps Google content behind its approvals.
 */
export function branchGoogleDataAt(source: {
  googleDataAt: Date | null
  messages: ReadonlyArray<{ parts: unknown }>
}): Date | null {
  if (source.googleDataAt) {
    return source.googleDataAt
  }

  return chatHoldsGoogleData({ messages: source.messages }) ? new Date() : null
}

/**
 * Copies an owned chat, or its first messages up to and including
 * `messageId` (a message public id or internal id), into a new chat in the
 * same project with the same memory exclusion. The legal consent gate is the
 * caller's job.
 */
export async function branchChat(
  db: ReturnType<typeof useDb>,
  userId: number,
  chatSlug: string,
  messageId: string | undefined,
  logger?: SearchIndexLogger,
): Promise<{ id: string, slug: string, title: string }> {
  const chat = await db.query.chats.findFirst({
    where: {
      slug: chatSlug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      organizationId: true,
      title: true,
      projectId: true,
      memoryExcluded: true,
      googleDataAt: true,
    },
    with: {
      messages: {
        columns: {
          id: true,
          publicId: true,
          role: true,
          parts: true,
          tools: true,
          reasoning: true,
          usage: true,
          voiceInput: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  const persistedMessages = chat.messages.filter((message) => {
    return isPersistedMessageRole(message.role)
  })

  let messagesToCopy = persistedMessages

  if (messageId) {
    const branchIndex = persistedMessages.findIndex((message) => {
      return message.publicId === messageId
        || message.id === messageId
    })

    if (branchIndex === -1) {
      throw createError({
        message: 'Message not found in this chat.',
        status: 400,
      })
    }

    messagesToCopy = persistedMessages.slice(0, branchIndex + 1)
  }

  const title = buildBranchTitle(chat.title)
  const googleDataAt = branchGoogleDataAt({
    googleDataAt: chat.googleDataAt,
    messages: messagesToCopy,
  })

  const projectId = await toOpenProjectId(db, userId, chat.projectId)
  const newChat = await db
    .insert(schema.chats)
    .values({
      userId,
      organizationId: chat.organizationId,
      title,
      ...(projectId ? { projectId } : {}),
      ...(chat.memoryExcluded ? { memoryExcluded: true } : {}),
      ...(googleDataAt ? { googleDataAt } : {}),
    })
    .returning({
      id: schema.chats.id,
      slug: schema.chats.slug,
    })
    .get()

  await insertBranchedMessages(
    db,
    newChat.id,
    messagesToCopy.map((message) => {
      return {
        role: message.role,
        parts: message.parts,
        tools: message.tools,
        reasoning: message.reasoning,
        usage: message.usage,
        voiceInput: message.voiceInput,
        createdAt: message.createdAt,
      }
    }),
    userId,
    logger,
  )

  await refreshProjectActivityAt([projectId], userId, db)
  await markProjectsMemoryStale([projectId], userId, db)

  return { id: newChat.id, slug: newChat.slug, title }
}
