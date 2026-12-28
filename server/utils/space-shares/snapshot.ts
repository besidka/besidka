import type { UIMessage } from 'ai'
import type { BatchItem } from 'drizzle-orm/batch'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { SpaceShareRow } from '~~/server/utils/space-shares/access'
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { ulid } from 'ulid'
import { isPersistedMessageRole } from '#shared/utils/chat-message-role'
import { isConnectorUsagePart } from '#shared/utils/connectors-parts'
import { isDataDocumentPart } from '#shared/utils/documents'
import { isGoogleExternalSource } from '#shared/utils/google-data-policy'
import * as schema from '~~/server/db/schema'
import {
  dropEmptyUserMessages,
  filterPublicParts,
} from '~~/server/utils/chats/share-public-parts'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import {
  extractStorageKeyFromFileUrl,
  getOwnedFilesByStorageKeys,
} from '~~/server/utils/files/file-governance'
import { isForeignKeyViolation } from '~~/server/utils/foreign-key-violation'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { chatHoldsGoogleData } from '~~/server/utils/tool-approval/google'

/**
 * The copy of a chat that its readers see (BES-825). It is written next to
 * the old one, and one statement at the end makes it the shown one, so a
 * reader sees the old copy or the new one and never a part of either.
 */

type DbClient = ReturnType<typeof useDb>

export interface SnapshotMessage {
  id: string
  role: 'user' | 'assistant'
  parts: UIMessage['parts']
  reasoning: ReasoningLevel
}

export interface ShareableChat {
  id: string
  title: string
  organizationId: number | null
  projectId: string | null
  holdsGoogleData: boolean
  usedConnector: boolean
  /** What a reader would see, with the same redaction as a public link. */
  messages: SnapshotMessage[]
  /** The rows of these messages in the chat itself. */
  messageRowIds: number[]
}

const WRITE_BATCH_SIZE = 50
const MAX_BATCH_QUERY_PARAMS = 90

const {
  chats,
  documents,
  files,
  messages,
  spaceShareFiles,
  spaceShareMessages,
  spaceShares,
} = schema

/** A chat of this person, or null. One statement reads all of it. */
export async function readShareableChat(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<ShareableChat | null> {
  const chat = await db.query.chats.findFirst({
    where: { slug, userId, RAW: isInReachableSpace },
    columns: {
      id: true,
      title: true,
      organizationId: true,
      projectId: true,
      googleDataAt: true,
    },
    with: {
      messages: {
        columns: {
          id: true,
          publicId: true,
          role: true,
          parts: true,
          reasoning: true,
        },
        orderBy: { createdAt: 'asc', id: 'asc' },
      },
    },
  })

  if (!chat) {
    return null
  }

  const messages = chat.messages
    .filter(message => isPersistedMessageRole(message.role))
    .map((message) => {
      return {
        id: message.publicId ?? message.id,
        rowId: decodePublicId(message.id),
        role: message.role,
        parts: message.parts,
        reasoning: message.reasoning,
      }
    })

  const shown = dropEmptyUserMessages(filterPublicParts(messages))

  return {
    id: chat.id,
    title: chat.title ?? '',
    organizationId: chat.organizationId,
    projectId: chat.projectId,
    holdsGoogleData: chatHoldsGoogleData({
      googleDataAt: chat.googleDataAt,
      messages: chat.messages,
    }),
    usedConnector: chat.messages.some((message) => {
      return message.role === 'assistant'
        && message.parts.some(part => isConnectorUsagePart(part))
    }),
    messages: shown.map(({ rowId: _rowId, ...message }) => message),
    messageRowIds: shown.map(message => message.rowId),
  }
}

function chunksOf<Item>(items: Item[], size: number): Item[][] {
  return Array.from(
    { length: Math.ceil(items.length / size) },
    (_item, index) => items.slice(index * size, (index + 1) * size),
  )
}

/**
 * The files that these messages show: attachments, generated images and
 * documents of the author. Never a copy of a Google file, and never a file
 * that a project holds.
 */
export async function findSnapshotFileIds(
  db: DbClient,
  userId: number,
  chatId: string,
  messages: Pick<SnapshotMessage, 'parts'>[],
): Promise<string[]> {
  const storageKeys = new Set<string>()
  const documentIds = new Set<string>()

  for (const part of messages.flatMap(message => message.parts)) {
    if (part.type === 'file' && !part.url.startsWith('data:')) {
      const storageKey = extractStorageKeyFromFileUrl(part.url)

      if (storageKey) {
        storageKeys.add(storageKey)
      }
    }

    if (isDataDocumentPart(part) && part.data.documentId !== null) {
      documentIds.add(part.data.documentId)
    }
  }

  const ownFiles = await getOwnedFilesByStorageKeys(userId, [...storageKeys])
  const fileIds = new Set([...ownFiles.values()]
    .filter(file => !isGoogleExternalSource(file.externalSource))
    .map(file => file.id))

  for (const chunk of chunksOf([...documentIds], MAX_BATCH_QUERY_PARAMS)) {
    const rows = await db
      .select({ fileId: files.id })
      .from(documents)
      .innerJoin(files, and(
        eq(files.id, documents.fileId),
        eq(files.userId, documents.userId),
        isInReachableSpace(files),
      ))
      .where(and(
        inArray(documents.id, chunk),
        eq(documents.originChatId, chatId),
        eq(documents.userId, userId),
        eq(documents.status, 'ready'),
        isInReachableSpace(documents),
      ))

    for (const row of rows) {
      fileIds.add(row.fileId)
    }
  }

  return [...fileIds]
}

/** Rows of this share that belong to another copy than the shown one. */
function deleteOtherSnapshots(
  db: DbClient,
  shareId: string,
  snapshotId: string,
) {
  const isShown = sql`exists (select 1 from ${spaceShares}
    where ${eq(spaceShares.id, shareId)}
      and ${spaceShares.snapshotId} = ${snapshotId})`

  return [
    db.delete(spaceShareMessages).where(and(
      eq(spaceShareMessages.shareId, shareId),
      ne(spaceShareMessages.snapshotId, snapshotId),
      isShown,
    )),
    db.delete(spaceShareFiles).where(and(
      eq(spaceShareFiles.shareId, shareId),
      ne(spaceShareFiles.snapshotId, snapshotId),
      isShown,
    )),
  ] as const
}

/** False when the share or a file of it was deleted at the same time. */
async function insertSnapshotRows(
  db: DbClient,
  inserts: BatchItem<'sqlite'>[],
): Promise<boolean> {
  try {
    for (const chunk of chunksOf(inserts, WRITE_BATCH_SIZE)) {
      await db.batch(chunk as [BatchItem<'sqlite'>])
    }

    return true
  } catch (exception) {
    if (!isForeignKeyViolation(exception)) {
      throw exception
    }

    return false
  }
}

async function deleteSnapshot(
  db: DbClient,
  shareId: string,
  snapshotId: string,
): Promise<void> {
  await db.batch([
    db.delete(spaceShareMessages).where(and(
      eq(spaceShareMessages.shareId, shareId),
      eq(spaceShareMessages.snapshotId, snapshotId),
    )),
    db.delete(spaceShareFiles).where(and(
      eq(spaceShareFiles.shareId, shareId),
      eq(spaceShareFiles.snapshotId, snapshotId),
    )),
  ])
}

export function createSnapshotConflictError() {
  return createError({
    message: 'The chat was not shared',
    status: 409,
    why: 'It changed or was shared from another tab at the same time.',
    fix: 'Try again.',
  })
}

/**
 * Replaces the copy that readers see with the chat as it is now. The author
 * has confirmed the Google data of `chat`, if it holds any. `chat` was read a
 * moment ago, so the last step counts again and changes nothing when a row is
 * missing: another update may have deleted rows of this copy, and the author
 * may have deleted a message of the chat, which must not come back here.
 */
export async function replaceSnapshot(
  db: DbClient,
  userId: number,
  share: Pick<SpaceShareRow, 'id'>,
  chat: ShareableChat,
): Promise<void> {
  const snapshotId = ulid()
  const fileIds = await findSnapshotFileIds(
    db,
    userId,
    chat.id,
    chat.messages,
  )
  const inserts = [
    ...chat.messages.map((message, position) => {
      return db.insert(spaceShareMessages).values({
        shareId: share.id,
        snapshotId,
        position,
        messageId: message.id,
        role: message.role,
        parts: message.parts,
        reasoning: message.reasoning,
      })
    }),
    ...fileIds.map((fileId) => {
      return db.insert(spaceShareFiles).values({
        shareId: share.id,
        snapshotId,
        fileId,
      })
    }),
  ]

  if (!await insertSnapshotRows(db, inserts)) {
    await deleteSnapshot(db, share.id, snapshotId)

    throw createSnapshotConflictError()
  }

  const now = new Date()
  const [shown] = await db.batch([
    db.update(spaceShares)
      .set({
        snapshotId,
        title: chat.title,
        sharedAt: now,
        googleOptInAt: chat.holdsGoogleData ? now : null,
      })
      .where(and(
        eq(spaceShares.id, share.id),
        eq(spaceShares.userId, userId),
        isInReachableSpace(spaceShares),
        sql`exists (select 1 from ${chats}
          where ${chats.id} = ${spaceShares.chatId}
            and ${chats.userId} = ${userId}
            and ${chats.organizationId} = ${spaceShares.organizationId})`,
        sql`(select count(*) from ${spaceShareMessages}
          where ${spaceShareMessages.shareId} = ${spaceShares.id}
            and ${spaceShareMessages.snapshotId} = ${snapshotId}
        ) = ${chat.messages.length}`,
        sql`(select count(*) from ${messages}
          where ${messages.chatId} = ${spaceShares.chatId}
            and ${messages.id} in (
              select value from json_each(${JSON.stringify(chat.messageRowIds)})
            )
        ) = ${chat.messageRowIds.length}`,
      ))
      .returning({ id: spaceShares.id }),
    ...deleteOtherSnapshots(db, share.id, snapshotId),
  ])

  if (shown.length > 0) {
    return
  }

  await deleteSnapshot(db, share.id, snapshotId)

  throw createSnapshotConflictError()
}

/**
 * The shown copy of a share. The join reads the current `snapshotId`, so an
 * update in the middle of the request cannot empty the answer.
 */
export function selectSnapshotMessages(db: DbClient, shareId: string) {
  return db
    .select({
      id: spaceShareMessages.messageId,
      role: spaceShareMessages.role,
      parts: spaceShareMessages.parts,
      reasoning: spaceShareMessages.reasoning,
    })
    .from(spaceShareMessages)
    .innerJoin(spaceShares, and(
      eq(spaceShares.id, spaceShareMessages.shareId),
      eq(spaceShares.snapshotId, spaceShareMessages.snapshotId),
    ))
    .where(eq(spaceShareMessages.shareId, shareId))
    .orderBy(asc(spaceShareMessages.position))
}

/** What the author has not shown yet. */
export function compareWithSnapshot(
  chat: ShareableChat,
  shown: { title: string, messages: SnapshotMessage[] },
): { newMessagesCount: number, hasChanges: boolean } {
  const partsById = new Map(shown.messages.map((message) => {
    return [message.id, JSON.stringify(message.parts)]
  }))
  const newMessagesCount = chat.messages.filter((message) => {
    return !partsById.has(message.id)
  }).length

  return {
    newMessagesCount,
    hasChanges: newMessagesCount > 0
      || chat.title !== shown.title
      || chat.messages.length !== shown.messages.length
      || chat.messages.some((message) => {
        return partsById.get(message.id) !== JSON.stringify(message.parts)
      }),
  }
}
