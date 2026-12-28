import type { UIMessage } from 'ai'
import type {
  SharedSpaceChat,
  SpaceShareMessage,
  SpaceShareSummary,
} from '#shared/types/space-sharing.d'
import type { SpaceShareList } from '#shared/utils/space-sharing'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OpenSpaceShare } from '~~/server/utils/space-shares/access'
import type { SnapshotMessage } from '~~/server/utils/space-shares/snapshot'
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm'
import { ARTIFACT_DATA_PART_TYPE } from '#shared/utils/artifacts'
import { isDataDocumentPart } from '#shared/utils/documents'
import * as schema from '~~/server/db/schema'
import { decodeArtifactId } from '~~/server/utils/artifacts/store'
import {
  buildBranchTitle,
  insertBranchedMessages,
} from '~~/server/utils/chats/branch'
import {
  dropEmptyUserMessages,
  filterPublicParts,
} from '~~/server/utils/chats/share-public-parts'
import {
  buildSharedPart,
  dropDocumentParts,
} from '~~/server/utils/documents/share'
import {
  extractStorageKeyFromFileUrl,
} from '~~/server/utils/files/file-governance'
import {
  buildOwnedFileUrl,
  hideFileParts,
  stripFileParts,
} from '~~/server/utils/files/rewrite-share-file-urls'
import { refreshProjectActivityAt } from '~~/server/utils/projects/activity'
import { markProjectsMemoryStale } from '~~/server/utils/projects/memory'
import {
  createSpaceShareNotFoundError,
  findOpenSpaceShare,
  isSharedByPerson,
  isSharedWithPerson,
} from '~~/server/utils/space-shares/access'
import { selectSnapshotMessages } from '~~/server/utils/space-shares/snapshot'
import { isInReachableSpace, isInSpace } from '~~/server/utils/spaces/filters'

/**
 * What a colleague gets from a chat that is shared inside an organization
 * (BES-825): the page, the lists and a private copy of their own.
 */

type DbClient = ReturnType<typeof useDb>

type MessagePart = UIMessage['parts'][number]

interface ShownFile {
  storageKey: string
  name: string
  size: number
  type: string
}

const MAX_BATCH_QUERY_PARAMS = 90

const {
  artifacts,
  documents,
  files,
  spaceShareFiles,
  spaceShareMessages,
  spaceShares,
  users,
} = schema

async function requireOpenSpaceShare(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<OpenSpaceShare> {
  const share = await findOpenSpaceShare(db, userId, slug)

  if (!share) {
    throw createSpaceShareNotFoundError()
  }

  return share
}

/**
 * The copy is redacted when it is written. It passes the same filter again,
 * so a kind of part that Besidka learns to hide later is hidden here too.
 */
async function readShownMessages(
  db: DbClient,
  share: OpenSpaceShare,
): Promise<SnapshotMessage[]> {
  return filterPublicParts(await selectSnapshotMessages(db, share.id))
}

/** The files of the shown copy, by their id. Empty without `showFiles`. */
async function listShownFiles(
  db: DbClient,
  share: OpenSpaceShare,
): Promise<Map<string, ShownFile>> {
  if (!share.showFiles) {
    return new Map()
  }

  const rows = await db
    .select({
      id: files.id,
      storageKey: files.storageKey,
      name: files.name,
      size: files.size,
      type: files.type,
    })
    .from(spaceShareFiles)
    .innerJoin(files, and(
      eq(files.id, spaceShareFiles.fileId),
      eq(files.userId, share.userId),
      isInReachableSpace(files),
    ))
    .where(and(
      eq(spaceShareFiles.shareId, share.id),
      eq(spaceShareFiles.snapshotId, share.snapshotId),
    ))

  return new Map(rows.map(({ id, ...file }) => [id, file]))
}

/** Without the files that a reader cannot open, so no name of one is left. */
async function keepShownFileParts(
  db: DbClient,
  share: OpenSpaceShare,
  messages: SnapshotMessage[],
): Promise<SnapshotMessage[]> {
  const shownFiles = await listShownFiles(db, share)
  const storageKeys = new Set([...shownFiles.values()].map((file) => {
    return file.storageKey
  }))

  return messages.map((message) => {
    return {
      ...message,
      parts: message.parts.filter((part) => {
        const storageKey = part.type === 'file'
          ? extractStorageKeyFromFileUrl(part.url)
          : null

        return part.type !== 'file'
          || (storageKey !== null && storageKeys.has(storageKey))
      }),
    }
  })
}

/** The shown file of each document that these messages have. */
async function findDocumentFiles(
  db: DbClient,
  share: OpenSpaceShare,
  messages: SnapshotMessage[],
  shownFiles: ReadonlyMap<string, ShownFile>,
): Promise<Map<string, ShownFile>> {
  const documentIds = [...new Set(messages.flatMap((message) => {
    return message.parts.flatMap((part) => {
      return isDataDocumentPart(part) && part.data.documentId !== null
        ? [part.data.documentId]
        : []
    })
  }))]
  const filesByDocument = new Map<string, ShownFile>()

  if (shownFiles.size === 0) {
    return filesByDocument
  }

  for (
    let offset = 0;
    offset < documentIds.length;
    offset += MAX_BATCH_QUERY_PARAMS
  ) {
    const rows = await db
      .select({ id: documents.id, fileId: documents.fileId })
      .from(documents)
      .where(and(
        inArray(
          documents.id,
          documentIds.slice(offset, offset + MAX_BATCH_QUERY_PARAMS),
        ),
        eq(documents.userId, share.userId),
        eq(documents.status, 'ready'),
        isInReachableSpace(documents),
      ))

    for (const row of rows) {
      const file = row.fileId ? shownFiles.get(row.fileId) : undefined

      if (file) {
        filesByDocument.set(row.id, file)
      }
    }
  }

  return filesByDocument
}

/**
 * The files as links that only the session of a reader opens, see
 * `isFileOpenInSpaceShare`. A document is a card without its id.
 */
async function showFileParts(
  db: DbClient,
  share: OpenSpaceShare,
  messages: SnapshotMessage[],
): Promise<SnapshotMessage[]> {
  const shownFiles = await listShownFiles(db, share)
  const storageKeys = new Set([...shownFiles.values()].map((file) => {
    return file.storageKey
  }))
  const documentFiles = await findDocumentFiles(
    db,
    share,
    messages,
    shownFiles,
  )

  function toShownPart(part: MessagePart): MessagePart | null {
    if (isDataDocumentPart(part)) {
      if (part.data.documentId === null) {
        return part
      }

      const file = documentFiles.get(part.data.documentId)

      return buildSharedPart(part.data, file
        ? {
          url: `/files/${file.storageKey}`,
          name: file.name,
          size: file.size,
          type: file.type,
        }
        : null) as unknown as MessagePart
    }

    if (part.type !== 'file' || !share.showFiles) {
      return part
    }

    const storageKey = extractStorageKeyFromFileUrl(part.url)

    return storageKey && storageKeys.has(storageKey)
      ? { ...part, url: buildOwnedFileUrl(part.url, storageKey) }
      : null
  }

  return (share.showFiles ? messages : hideFileParts(messages))
    .map((message) => {
      return {
        ...message,
        parts: message.parts
          .map(toShownPart)
          .filter((part): part is MessagePart => part !== null),
      }
    })
}

/** The chat itself, only for its author. Null for everybody else. */
function ownChatSlug(userId: number) {
  const { chats } = schema

  return sql<string | null>`(
    select ${chats.slug} from ${chats}
    where ${chats.id} = ${spaceShares.chatId}
      and ${chats.userId} = ${userId}
      and ${isInReachableSpace(chats)}
  )`
}

export async function readSharedChat(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<SharedSpaceChat> {
  const share = await requireOpenSpaceShare(db, userId, slug)
  const [author] = await db
    .select({ name: users.name, chatSlug: ownChatSlug(userId) })
    .from(users)
    .innerJoin(spaceShares, eq(spaceShares.id, share.id))
    .where(eq(users.id, share.userId))
    .limit(1)
  const messages = await showFileParts(
    db,
    share,
    await readShownMessages(db, share),
  )

  return {
    slug: share.slug,
    title: share.title,
    organizationId: share.organizationId,
    authorName: author?.name ?? '',
    chatSlug: author?.chatSlug ?? null,
    audience: share.audience,
    showFiles: share.showFiles,
    sharedAt: share.sharedAt.toISOString(),
    messages: dropEmptyUserMessages(messages) satisfies SpaceShareMessage[],
  }
}

/**
 * Chats that others share with this person in one organization, or that the
 * person shares there. With `projectId` only chats that are in this project,
 * which the caller has opened.
 */
export async function listSpaceShares(
  db: DbClient,
  userId: number,
  input: {
    organizationId: number
    list: SpaceShareList
    projectId?: string
    limit: number
    offset: number
  },
): Promise<{ items: SpaceShareSummary[], hasMore: boolean }> {
  const { chats } = schema
  const rows = await db
    .select({
      slug: spaceShares.slug,
      kind: spaceShares.kind,
      title: spaceShares.title,
      authorName: users.name,
      audience: spaceShares.audience,
      sharedAt: spaceShares.sharedAt,
      chatSlug: ownChatSlug(userId),
    })
    .from(spaceShares)
    .innerJoin(users, eq(users.id, spaceShares.userId))
    .where(and(
      eq(spaceShares.organizationId, input.organizationId),
      input.list === 'with-me'
        ? isSharedWithPerson(spaceShares, userId)
        : isSharedByPerson(spaceShares, userId),
      input.projectId === undefined
        ? undefined
        : sql`exists (select 1 from ${chats}
          where ${chats.id} = ${spaceShares.chatId}
            and ${eq(chats.projectId, input.projectId)}
            and ${isInSpace(chats, input.organizationId)})`,
    ))
    .orderBy(desc(spaceShares.sharedAt), desc(spaceShares.id))
    .limit(input.limit + 1)
    .offset(input.offset)

  return {
    items: rows.slice(0, input.limit).map((row) => {
      return { ...row, sharedAt: row.sharedAt?.toISOString() ?? '' }
    }),
    hasMore: rows.length > input.limit,
  }
}

/**
 * A private chat of the reader with the shown messages, or with the first of
 * them up to `messageId`. It stays when the share ends, but its files close
 * together with the share. A copy of a chat with Google data keeps the mark.
 */
export async function copySharedChat(
  db: DbClient,
  userId: number,
  slug: string,
  messageId: string | undefined,
  logger: LoggerLike,
): Promise<{ slug: string }> {
  const share = await requireOpenSpaceShare(db, userId, slug)
  const shown = await readShownMessages(db, share)
  const lastIndex = messageId === undefined
    ? shown.length - 1
    : shown.findIndex(message => message.id === messageId)

  if (messageId !== undefined && lastIndex === -1) {
    throw createSpaceShareNotFoundError()
  }

  const copied = shown.slice(0, lastIndex + 1)
  const messages = dropDocumentParts(dropEmptyUserMessages(
    share.showFiles
      ? await keepShownFileParts(db, share, copied)
      : stripFileParts(copied),
  ))
  const projectId = share.audience === 'project' ? share.projectId : null
  const chat = await db.insert(schema.chats)
    .values({
      userId,
      organizationId: share.organizationId,
      title: buildBranchTitle(share.title),
      branchedFromShareSlug: share.slug,
      ...(projectId ? { projectId } : {}),
      ...(share.googleOptInAt ? { googleDataAt: share.googleOptInAt } : {}),
    })
    .returning({ id: schema.chats.id, slug: schema.chats.slug })
    .get()

  await insertBranchedMessages(
    db,
    chat.id,
    messages.map(({ role, parts }) => ({ role, parts })),
    userId,
    logger,
  )
  await refreshProjectActivityAt([projectId], userId, db)
  await markProjectsMemoryStale([projectId], userId, db)

  return { slug: chat.slug }
}

/** The files that a copy of a shared chat can still show to its owner. */
export async function listOpenFileKeys(
  db: DbClient,
  userId: number,
  slug: string,
): Promise<Set<string>> {
  const share = await findOpenSpaceShare(db, userId, slug)

  return share
    ? new Set([...(await listShownFiles(db, share)).values()].map((file) => {
      return file.storageKey
    }))
    : new Set()
}

export interface SpaceShareArtifact {
  organizationId: number
  authorId: number
  /** The title in the shared copy, never a newer one. */
  title: string | null
}

/**
 * An artifact version that the shown copy has. It must still belong to the
 * author of the chat, so a chat that names somebody else's opens nothing.
 */
export async function findSharedArtifact(
  db: DbClient,
  userId: number,
  input: { slug: string, artifactId: string, version: number },
): Promise<SpaceShareArtifact | null> {
  const share = await findOpenSpaceShare(db, userId, input.slug)
  const artifactId = decodeArtifactId(input.artifactId)

  if (!share || artifactId === null) {
    return null
  }

  const part = sql`json_each(${spaceShareMessages.parts}) as part`
  const [row] = await db
    .select({
      title: sql<unknown>`json_extract(part.value, '$.data.title')`,
    })
    .from(sql`${spaceShareMessages}, ${part}`)
    .innerJoin(artifacts, and(
      eq(artifacts.id, artifactId),
      eq(artifacts.userId, share.userId),
      isInSpace(artifacts, share.organizationId),
      gt(artifacts.currentVersion, 0),
    ))
    .where(and(
      eq(spaceShareMessages.shareId, share.id),
      eq(spaceShareMessages.snapshotId, share.snapshotId),
      sql`json_extract(part.value, '$.type') = ${ARTIFACT_DATA_PART_TYPE}`,
      sql`json_extract(part.value, '$.data.artifactId') = ${input.artifactId}`,
      sql`json_extract(part.value, '$.data.version') = ${input.version}`,
    ))
    .limit(1)

  return row
    ? {
      organizationId: share.organizationId,
      authorId: share.userId,
      title: typeof row.title === 'string' ? row.title : null,
    }
    : null
}
