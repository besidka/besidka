import { and, desc, eq, or, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { DOCUMENT_DATA_PART_TYPE } from '#shared/utils/documents'
import { getOwnedDocument } from '~~/server/utils/documents/store'
import type { DocumentRow } from '~~/server/utils/documents/store'

type DbClient = ReturnType<typeof useDb>

/**
 * The id that names a document across its versions: the first version's id.
 * A row made before versions existed, or the first version itself, has no
 * `rootDocumentId` and is its own root.
 */
export function getDocumentRootId(
  row: Pick<DocumentRow, 'id' | 'rootDocumentId'>,
): string {
  return row.rootDocumentId ?? row.id
}

export function getDocumentRevision(
  row: Pick<DocumentRow, 'revision'>,
): number {
  return row.revision ?? 1
}

function isRootOrVersionOf(rootDocumentId: string) {
  return or(
    eq(schema.documents.id, rootDocumentId),
    eq(schema.documents.rootDocumentId, rootDocumentId),
  )
}

/**
 * The ids of the documents that persisted messages of a chat show in a
 * `data-document` part. The ids are compared in code: `documents.id` is
 * stored as a number (`publicId`) and the part holds the public string.
 */
async function getDocumentIdsShownInChat(
  db: DbClient,
  chatId: string,
): Promise<Set<string>> {
  const rows = await db.select({
    documentId: sql<string | null>`json_extract(part.value, '$.data.documentId')`,
  })
    .from(sql`${schema.messages}, json_each(${schema.messages.parts}) as part`)
    .where(and(
      eq(schema.messages.chatId, chatId),
      sql`json_extract(part.value, '$.type') = ${DOCUMENT_DATA_PART_TYPE}`,
    ))

  return new Set(rows.flatMap((row) => {
    return typeof row.documentId === 'string' ? [row.documentId] : []
  }))
}

/**
 * The user's document when this chat may work with it: it was made in this
 * chat, or a persisted message of this chat carries a `data-document` part
 * for it (an own-chat branch keeps the parts of the chat it came from).
 * Returns null otherwise, so an id copied from another chat reads nothing.
 */
export async function getChatScopedDocument(
  db: DbClient,
  input: { userId: number, chatId: string, documentId: string },
): Promise<DocumentRow | null> {
  const row = await getOwnedDocument(db, input.userId, input.documentId)

  if (!row) {
    return null
  }

  if (row.originChatId === input.chatId) {
    return row
  }

  const [referenced] = await db.select({ id: schema.messages.id })
    .from(schema.messages)
    .where(and(
      eq(schema.messages.chatId, input.chatId),
      sql`exists (
        select 1 from json_each(${schema.messages.parts}) as part
        where json_extract(part.value, '$.type') = ${DOCUMENT_DATA_PART_TYPE}
          and json_extract(part.value, '$.data.documentId') = ${row.id}
      )`,
    ))
    .limit(1)

  return referenced ? row : null
}

export interface ChatDocumentRevisions {
  /** The newest version this chat shows that still has a spec to read. */
  latestReadable: DocumentRow | null
  /** The highest version number this chat shows, readable or not. */
  newestRevision: number
}

/**
 * The versions of a document that this chat shows (made in it, or shown by
 * a `data-document` part of one of its messages), so a
 * chat never reads or continues a version made in one of its branches: the
 * newest one that still has a spec (null when every shown version lost its
 * spec: deleted file, expired render), and the highest version number shown,
 * which tells the caller when the newest version could not be read.
 */
export async function getChatDocumentRevisions(
  db: DbClient,
  input: { userId: number, chatId: string, rootDocumentId: string },
): Promise<ChatDocumentRevisions> {
  const versions = await db.select()
    .from(schema.documents)
    .where(and(
      eq(schema.documents.userId, input.userId),
      isRootOrVersionOf(input.rootDocumentId),
    ))
    .orderBy(
      desc(sql`coalesce(${schema.documents.revision}, 1)`),
      desc(schema.documents.id),
    )
  const shownIds = versions.every((row) => {
    return row.originChatId === input.chatId
  })
    ? new Set<string>()
    : await getDocumentIdsShownInChat(db, input.chatId)
  const rows = versions.filter((row) => {
    return row.originChatId === input.chatId || shownIds.has(row.id)
  })

  return {
    latestReadable: rows.find(row => row.specR2Key !== null) ?? null,
    newestRevision: rows[0] ? getDocumentRevision(rows[0]) : 0,
  }
}

export interface DocumentVersionSummary {
  id: string
  revision: number
  format: DocumentRow['format']
  title: string | null
  status: DocumentRow['status']
}

/**
 * Every version of the user's document, oldest first, for the version
 * switcher of the preview panel. The owner sees all of them, wherever each
 * was made: the switcher is the owner's own view, not a chat's context.
 */
export async function listDocumentVersions(
  db: DbClient,
  input: { userId: number, rootDocumentId: string },
): Promise<DocumentVersionSummary[]> {
  const rows = await db.select({
    id: schema.documents.id,
    revision: schema.documents.revision,
    format: schema.documents.format,
    title: schema.documents.title,
    status: schema.documents.status,
  })
    .from(schema.documents)
    .where(and(
      eq(schema.documents.userId, input.userId),
      isRootOrVersionOf(input.rootDocumentId),
    ))

  return rows.map((row) => {
    return { ...row, revision: getDocumentRevision(row) }
  }).sort((left, right) => {
    return left.revision - right.revision
  })
}

/**
 * The revision the next version of a document gets: one past the highest
 * revision of any of its versions, so an edit made from an older version
 * never collides with a newer one.
 */
export async function getNextDocumentRevision(
  db: DbClient,
  input: { userId: number, rootDocumentId: string },
): Promise<number> {
  const [row] = await db.select({
    maxRevision: sql<number>`max(coalesce(${schema.documents.revision}, 1))`
      .mapWith(Number),
  })
    .from(schema.documents)
    .where(and(
      eq(schema.documents.userId, input.userId),
      isRootOrVersionOf(input.rootDocumentId),
    ))

  return (row?.maxRevision || 0) + 1
}

/**
 * Whether an insert failed only because another version took the same
 * revision number first (two edits of one document in one reply).
 */
export function isRevisionConflictError(exception: unknown): boolean {
  const message = exception instanceof Error
    ? `${exception.message} ${String((exception as { cause?: unknown }).cause ?? '')}`
    : String(exception)

  return message.includes('uq_documents_root_revision')
    || (message.includes('UNIQUE constraint failed')
      && message.includes('documents.root_document_id'))
}
