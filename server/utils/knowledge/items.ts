import type {
  KnowledgeItem,
  KnowledgeMode,
} from '#shared/types/project-knowledge.d'
import type { SQL } from 'drizzle-orm'
import { and, asc, eq, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { isPersonalKnowledgeItemSql } from '~~/server/utils/knowledge/quota'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

export type KnowledgeItemRow = typeof schema.projectKnowledgeItems.$inferSelect

export interface KnowledgeProjectState {
  mode: KnowledgeMode | null
  version: number
  packVersion: number | null
  /** The person whose folder in R2 has the text and the packs. */
  storageUserId: number
}

/**
 * The project of this owner, for a caller that already checked who asks. The
 * files of a project that were given to the organization do not depend on
 * the membership of the owner (BES-823).
 */
export function isKnowledgeProjectOf(userId: number): SQL {
  const { projects } = schema

  return sql`(
    ${projects.userId} = ${userId}
    and (${projects.filesGivenAt} is not null
      or ${isInReachableSpace(projects)})
  )`
}

/** A new owner of the project does not move the objects in R2. */
export function knowledgeStorageUserIdSql(): SQL<number> {
  const { projects } = schema

  return sql<number>`coalesce(
    ${projects.knowledgeStorageUserId}, ${projects.userId}
  )`.mapWith(Number)
}

/**
 * Maps a `project_knowledge_items` row to the wire shape: public ids for the
 * item (already hashed by the column type), project and linked file, ISO
 * timestamps and plain booleans for the nullable flags.
 */
export function toKnowledgeItemWire(row: KnowledgeItemRow): KnowledgeItem {
  return {
    id: row.id,
    projectId: encodePublicId(row.projectId),
    kind: row.kind,
    fileId: row.fileId === null ? null : encodePublicId(row.fileId),
    title: row.title,
    description: row.description,
    relativePath: row.relativePath,
    folderId: row.folderId,
    contentHash: row.contentHash,
    mediaType: row.mediaType,
    sizeBytes: row.sizeBytes,
    pageCount: row.pageCount,
    textBytes: row.textBytes,
    latinChars: row.latinChars,
    cyrillicChars: row.cyrillicChars,
    otherChars: row.otherChars,
    extractStatus: row.extractStatus,
    extractError: row.extractError,
    extractor: row.extractor,
    sendAsNativePdf: row.sendAsNativePdf === true,
    pinned: row.pinned === true,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Lists a project's knowledge items in pack order (`createdAt`, then id).
 * Scoped by user and project; a foreign project yields an empty list.
 */
export async function listKnowledgeItems(input: {
  userId: number
  projectId: number
}): Promise<KnowledgeItem[]> {
  const rows = await useDb()
    .select()
    .from(schema.projectKnowledgeItems)
    .where(and(
      eq(schema.projectKnowledgeItems.userId, input.userId),
      eq(schema.projectKnowledgeItems.projectId, input.projectId),
    ))
    .orderBy(
      asc(schema.projectKnowledgeItems.createdAt),
      asc(schema.projectKnowledgeItems.id),
    )

  return rows.map(toKnowledgeItemWire)
}

/**
 * Counts every knowledge item the user owns across all projects, the figure
 * `KNOWLEDGE_LIMITS.maxItemsPerUser` is enforced against. Scoped by user id,
 * so it never counts another account's rows. The items of a project whose
 * files belong to an organization count there.
 */
export async function countUserKnowledgeItems(
  userId: number,
): Promise<number> {
  const row = await useDb()
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.projectKnowledgeItems)
    .where(and(
      eq(schema.projectKnowledgeItems.userId, userId),
      isPersonalKnowledgeItemSql(
        sql`${schema.projectKnowledgeItems.projectId}`,
      ),
    ))
    .get()

  return row?.total ?? 0
}

/**
 * Reads the three knowledge columns of a project the user owns. The project
 * id is an internal integer matched with raw SQL. Returns null when the
 * project does not exist or belongs to someone else; `version` is
 * `knowledge_version` with null read as 0.
 */
export async function getKnowledgeProjectState(input: {
  userId: number
  projectId: number
}): Promise<KnowledgeProjectState | null> {
  const rows = await useDb()
    .select({
      mode: schema.projects.knowledgeMode,
      version: schema.projects.knowledgeVersion,
      packVersion: schema.projects.knowledgePackVersion,
      storageUserId: knowledgeStorageUserIdSql(),
    })
    .from(schema.projects)
    .where(and(
      sql`${schema.projects.id} = ${input.projectId}`,
      isKnowledgeProjectOf(input.userId),
    ))
    .limit(1)
  const row = rows[0]

  if (!row) {
    return null
  }

  return {
    mode: row.mode,
    version: row.version ?? 0,
    packVersion: row.packVersion,
    storageUserId: row.storageUserId,
  }
}
