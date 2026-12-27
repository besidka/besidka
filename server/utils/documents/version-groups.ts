import { createError } from 'evlog'
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const MAX_BATCH_QUERY_PARAMS = 90

/**
 * Most file ids one delete may grow to when it takes every version of the
 * documents it names: the bulk delete's own cap of 100 ids, so a delete with
 * versions never costs more storage and database calls than a bulk delete
 * did before. A delete that would grow past it is refused, never cut.
 */
export const DOCUMENT_VERSION_FILES_MAX = 100

/**
 * SQL that is true when the version aliased `newer` is a newer ready
 * version, with a file, of the same document as the version aliased by
 * `base` (`base` is the SQL of that table's name or alias). Versions are
 * ordered by revision (a row without one is version 1), then by id, so two
 * rows of one revision still give one newest.
 */
function newerReadyVersionOf(base: SQL): SQL {
  return sql`"newer"."user_id" = ${base}."user_id"
    and "newer"."status" = 'ready'
    and "newer"."file_id" is not null
    and coalesce("newer"."root_document_id", "newer"."id")
      = coalesce(${base}."root_document_id", ${base}."id")
    and (
      coalesce("newer"."revision", 1) > coalesce(${base}."revision", 1)
      or (
        coalesce("newer"."revision", 1) = coalesce(${base}."revision", 1)
        and "newer"."id" > ${base}."id"
      )
    )`
}

/**
 * True for a row of `documents` (the outer query's table) that is the
 * newest ready version of its document: the one row per document that the
 * Documents page and the Files manager list (BES-562).
 */
export function isNewestDocumentVersionSql(): SQL {
  return sql`not exists (
    select 1 from "documents" as "newer"
    where ${newerReadyVersionOf(sql`"documents"`)}
  )`
}

/**
 * True for a row of `files` (the outer query's table) that is the rendered
 * file of a ready document version with a newer ready version: the Files
 * manager hides it, because the newest version's row stands for the whole
 * document. Any other file, documents' newest versions included, is kept.
 */
export function isOlderDocumentVersionFileSql(): SQL {
  return sql`exists (
    select 1 from "documents" as "version"
    where "version"."file_id" = ${schema.files.id}
      and "version"."user_id" = ${schema.files.userId}
      and "version"."status" = 'ready'
      and exists (
        select 1 from "documents" as "newer"
        where ${newerReadyVersionOf(sql`"version"`)}
      )
  )`
}

/**
 * The ready versions with a file of the document that `base` belongs to:
 * how many there are and the bytes of their files, for the "vN" badge and
 * the size a whole document takes.
 */
function versionTotalsSql(base: SQL, column: 'count' | 'size'): SQL {
  const selected = column === 'count'
    ? sql`count(*)`
    : sql`coalesce(sum("all_file"."size"), 0)`

  return sql`(
    select ${selected} from "documents" as "all_version"
    inner join "files" as "all_file"
      on "all_file"."id" = "all_version"."file_id"
      and "all_file"."user_id" = "all_version"."user_id"
    where "all_version"."user_id" = ${base}."user_id"
      and "all_version"."status" = 'ready'
      and coalesce("all_version"."root_document_id", "all_version"."id")
        = coalesce(${base}."root_document_id", ${base}."id")
  )`
}

export function documentVersionCountSql() {
  return sql<number>`${versionTotalsSql(sql`"documents"`, 'count')}`
    .mapWith(Number)
}

export function documentVersionsSizeSql() {
  return sql<number>`${versionTotalsSql(sql`"documents"`, 'size')}`
    .mapWith(Number)
}

function fileDocumentSql(selected: SQL): SQL {
  return sql`(
    select ${selected} from "documents" as "version"
    where "version"."file_id" = ${schema.files.id}
      and "version"."user_id" = ${schema.files.userId}
      and "version"."status" = 'ready'
    limit 1
  )`
}

/**
 * For a row of `files`: the version number of the ready document version
 * the file renders, or null.
 */
export function fileDocumentRevisionSql() {
  return sql<number | null>`${fileDocumentSql(
    sql`coalesce("version"."revision", 1)`,
  )}`
}

/**
 * For a row of `files`: how many ready versions its document has, or null
 * when the file is no document's render.
 */
export function fileDocumentVersionCountSql() {
  return sql<number | null>`${fileDocumentSql(
    versionTotalsSql(sql`"version"`, 'count'),
  )}`
}

/**
 * For a row of `files`: the bytes of every ready version's file of its
 * document, or null when the file is no document's render.
 */
export function fileDocumentVersionsSizeSql() {
  return sql<number | null>`${fileDocumentSql(
    versionTotalsSql(sql`"version"`, 'size'),
  )}`
}

function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []

  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }

  return chunks
}

/**
 * The file ids to delete when the user deletes a document's row: the ids
 * given, plus the file of every other version of each document one of them
 * renders, in any state, so no older version stays behind in storage
 * (BES-562). Only rows of `userId` count, and the ids given come first.
 * The result is not capped: the routes refuse a delete that grows past
 * `DOCUMENT_VERSION_FILES_MAX` (`assertDocumentVersionFilesFit`).
 */
export async function expandDocumentVersionFileIds(
  db: DbClient,
  userId: number,
  fileIds: readonly string[],
): Promise<string[]> {
  const result = [...new Set(fileIds)]
  const rootIds = new Set<string>()

  for (const chunk of chunkItems(result, MAX_BATCH_QUERY_PARAMS)) {
    const rows = await db.select({
      id: schema.documents.id,
      rootDocumentId: schema.documents.rootDocumentId,
    })
      .from(schema.documents)
      .where(and(
        eq(schema.documents.userId, userId),
        isInReachableSpace(schema.documents),
        inArray(schema.documents.fileId, chunk),
      ))

    for (const row of rows) {
      rootIds.add(row.rootDocumentId ?? row.id)
    }
  }

  for (const chunk of chunkItems([...rootIds], MAX_BATCH_QUERY_PARAMS / 2)) {
    const rows = await db.select({ fileId: schema.documents.fileId })
      .from(schema.documents)
      .where(and(
        eq(schema.documents.userId, userId),
        isInReachableSpace(schema.documents),
        isNotNull(schema.documents.fileId),
        or(
          inArray(schema.documents.id, chunk),
          inArray(schema.documents.rootDocumentId, chunk),
        ),
      ))

    for (const row of rows) {
      if (row.fileId && !result.includes(row.fileId)) {
        result.push(row.fileId)
      }
    }
  }

  return result
}

/**
 * Refuses a delete whose files, with every document version, are more than
 * `DOCUMENT_VERSION_FILES_MAX`, so a delete never stops halfway and leaves
 * older versions behind.
 */
export function assertDocumentVersionFilesFit(fileIds: readonly string[]) {
  if (fileIds.length <= DOCUMENT_VERSION_FILES_MAX) {
    return
  }

  throw createError({
    message: 'Too many files to delete at once',
    status: 400,
    why: `With all their versions these documents have ${fileIds.length} `
      + `files, and one delete removes at most ${DOCUMENT_VERSION_FILES_MAX}.`,
    fix: 'Select fewer documents and delete them in parts.',
  })
}
