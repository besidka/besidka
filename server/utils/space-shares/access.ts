import type { AnyColumn, SQL } from 'drizzle-orm'
import { and, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import {
  isMemberWithSharing,
  isOpenProject,
} from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * Who can open what a member shares inside an organization (BES-825). This
 * file is the only place that reads the audience of a share, and every route
 * that opens one asks `isOpenSpaceShare`. Owners and admins have no right of
 * their own here. See "Shared chats" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

interface SpaceShareTable {
  id: AnyColumn
  userId: AnyColumn
  organizationId: AnyColumn
  chatId: AnyColumn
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

  return sql`exists (
    select 1 from ${chats}
    where ${chats.id} = ${table.chatId}
      and ${chats.userId} = ${table.userId}
      and ${chats.organizationId} = ${table.organizationId}
      and (
        ${table.audience} <> 'project'
        or ${chats.projectId} = ${table.projectId}
      )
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
    and ${isChatInPlace(table)}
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
    and ${isChatInPlace(table)}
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
    message: 'Shared chat not found',
    status: 404,
    why: 'It is not shared with you, or its author stopped sharing it.',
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

/**
 * A file that a share shows, for a person who can open the share now. There
 * is no token, so the file closes together with the share.
 */
export async function isFileOpenInSpaceShare(
  db: Pick<DbClient, 'select'>,
  userId: number,
  fileId: string,
): Promise<boolean> {
  const { files, spaceShareFiles, spaceShares } = schema
  const [row] = await db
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

  return row !== undefined
}
