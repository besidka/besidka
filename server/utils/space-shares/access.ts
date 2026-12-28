import type { AnyColumn, SQL } from 'drizzle-orm'
import type { DocumentFormat } from '#shared/utils/documents'
import { and, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  isMemberWithSharing,
  isOpenProject,
} from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * Who can open what a member shares inside an organization: a chat (BES-825),
 * an artifact or a document (BES-826). This file is the only place that reads
 * the audience of a share, and every route that opens one asks
 * `isOpenSpaceShare`. Owners and admins have no right of their own here. See
 * "Shared chats" and "Shared documents and artifacts" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

interface SpaceShareTable {
  id: AnyColumn
  userId: AnyColumn
  organizationId: AnyColumn
  kind: AnyColumn
  chatId: AnyColumn
  artifactId: AnyColumn
  version: AnyColumn
  documentId: AnyColumn
  audience: AnyColumn
  projectId: AnyColumn
  snapshotId: AnyColumn
}

export type SpaceShareRow = typeof schema.spaceShares.$inferSelect

/** An open share has a copy to show, so both are always there. */
export type OpenSpaceShare = SpaceShareRow & {
  snapshotId: string
  sharedAt: Date
}

/** The chat is still its author's and in the organization. */
function isChatInPlace(table: SpaceShareTable): SQL {
  const { chats } = schema

  return sql`(${table.kind} = 'chat' and exists (
    select 1 from ${chats}
    where ${chats.id} = ${table.chatId}
      and ${chats.userId} = ${table.userId}
      and ${chats.organizationId} = ${table.organizationId}
      and (
        ${table.audience} <> 'project'
        or ${chats.projectId} = ${table.projectId}
      )
  ))`
}

/**
 * The shared version is still there, the artifact is its author's, and the
 * site did not take it down.
 */
function isArtifactInPlace(table: SpaceShareTable): SQL {
  const { artifacts, artifactVersions } = schema

  return sql`(${table.kind} = 'artifact' and exists (
    select 1 from ${artifacts}
    inner join ${artifactVersions}
      on ${artifactVersions.artifactId} = ${artifacts.id}
      and ${artifactVersions.version} = ${table.version}
    where ${artifacts.id} = ${table.artifactId}
      and ${artifacts.userId} = ${table.userId}
      and ${artifacts.organizationId} = ${table.organizationId}
      and ${artifacts.currentVersion} > 0
      and ${artifacts.takedownAt} is null
  ))`
}

/** The shared revision still has its file in the library of the author. */
function isDocumentInPlace(table: SpaceShareTable): SQL {
  const { documents, files } = schema

  return sql`(${table.kind} = 'document' and exists (
    select 1 from ${documents}
    inner join ${files}
      on ${files.id} = ${documents.fileId}
      and ${files.userId} = ${table.userId}
      and ${files.organizationId} = ${table.organizationId}
      and ${files.heldByProjectId} is null
    where ${documents.id} = ${table.documentId}
      and ${documents.userId} = ${table.userId}
      and ${documents.organizationId} = ${table.organizationId}
      and ${documents.status} = 'ready'
  ))`
}

/** The author still has it, and can still open the project it is shown in. */
function isInPlace(table: SpaceShareTable): SQL {
  const { projects } = schema

  return sql`(
    (${isChatInPlace(table)}
      or ${isArtifactInPlace(table)}
      or ${isDocumentInPlace(table)})
    and (${table.audience} <> 'project' or exists (
      select 1 from ${projects}
      where ${projects.id} = ${table.projectId}
        and ${projects.organizationId} = ${table.organizationId}
        and ${isOpenProject(projects, table.userId)}
    ))
  )`
}

function isForPerson(table: SpaceShareTable, userId: number): SQL {
  const { projects, spaceSharePeople } = schema

  return sql`(
    ${table.audience} = 'organization'
    or (${table.audience} = 'people' and exists (
      select 1 from ${spaceSharePeople}
      where ${spaceSharePeople.shareId} = ${table.id}
        and ${spaceSharePeople.userId} = ${userId}
    ))
    or (${table.audience} = 'project' and exists (
      select 1 from ${projects}
      where ${projects.id} = ${table.projectId}
        and ${projects.organizationId} = ${table.organizationId}
        and ${isOpenProject(projects, userId)}
    ))
  )`
}

/** Shared with this person by somebody else, and open now. */
export function isSharedWithPerson(
  table: SpaceShareTable,
  userId: number,
): SQL {
  return sql`(
    ${table.userId} <> ${userId}
    and ${table.snapshotId} is not null
    and ${isMemberWithSharing(table.organizationId, userId)}
    and ${isMemberWithSharing(table.organizationId, table.userId)}
    and ${isInPlace(table)}
    and ${isForPerson(table, userId)}
  )`
}

/** Shared by this person. They see the page as its readers do. */
export function isSharedByPerson(
  table: SpaceShareTable,
  userId: number,
): SQL {
  return sql`(
    ${table.userId} = ${userId}
    and ${table.snapshotId} is not null
    and ${isInReachableSpace(table)}
    and ${isInPlace(table)}
  )`
}

export function isOpenSpaceShare(
  table: SpaceShareTable,
  userId: number,
): SQL {
  return sql`(${isSharedWithPerson(table, userId)}
    or ${isSharedByPerson(table, userId)})`
}

/** The same answer for a share that never existed and for a closed one. */
export function createSpaceShareNotFoundError() {
  return createError({
    message: 'This is not shared with you',
    status: 404,
    why: 'Its author stopped sharing it, or shares it with other people.',
  })
}

export async function findOpenSpaceShare(
  db: Pick<DbClient, 'select'>,
  userId: number,
  slug: string,
): Promise<OpenSpaceShare | null> {
  const { spaceShares } = schema
  const [share] = await db
    .select()
    .from(spaceShares)
    .where(and(
      eq(spaceShares.slug, slug),
      isOpenSpaceShare(spaceShares, userId),
    ))
    .limit(1)

  return share?.snapshotId && share.sharedAt
    ? { ...share, snapshotId: share.snapshotId, sharedAt: share.sharedAt }
    : null
}

export interface SpaceShareFile {
  /** What the readers of a shared document see. Null keeps the own name. */
  name: string | null
}

/**
 * A file that a shared chat shows, or the file of a shared document, for a
 * person who can open the share now. There is no token, so the file closes
 * together with the share, and while the organization has documents turned off.
 */
export async function findFileInSpaceShare(
  db: Pick<DbClient, 'select'>,
  userId: number,
  fileId: string,
): Promise<SpaceShareFile | null> {
  const { documents, files, spaceShareFiles, spaceShares } = schema
  const [inChat] = await db
    .select({ id: spaceShareFiles.id })
    .from(spaceShareFiles)
    .innerJoin(spaceShares, and(
      eq(spaceShares.id, spaceShareFiles.shareId),
      eq(spaceShares.snapshotId, spaceShareFiles.snapshotId),
      eq(spaceShares.showFiles, true),
      isOpenSpaceShare(spaceShares, userId),
    ))
    .innerJoin(files, and(
      eq(files.id, spaceShareFiles.fileId),
      eq(files.userId, spaceShares.userId),
      isInReachableSpace(files),
    ))
    .where(eq(spaceShareFiles.fileId, fileId))
    .limit(1)

  if (inChat) {
    return { name: null }
  }

  const [shared] = await db
    .select({
      title: spaceShares.title,
      organizationId: spaceShares.organizationId,
      format: documents.format,
    })
    .from(spaceShares)
    .innerJoin(documents, and(
      eq(documents.id, spaceShares.documentId),
      eq(documents.fileId, fileId),
    ))
    .where(and(
      eq(spaceShares.kind, 'document'),
      isOpenSpaceShare(spaceShares, userId),
    ))
    .limit(1)

  if (!shared) {
    return null
  }

  const policy = await loadOrganizationPolicy(db, shared.organizationId)

  return isFeatureGroupOff(policy, 'documents')
    ? null
    : { name: getSharedDocumentFileName(shared.title, shared.format) }
}

/** The name waits for "Update" together with the title. */
export function getSharedDocumentFileName(
  title: string,
  format: DocumentFormat,
): string {
  return `${title}.${format}`
}
