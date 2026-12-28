import type { SQL } from 'drizzle-orm'
import {
  and,
  eq,
  inArray,
  isNotNull,
  notExists,
  or,
  sql,
} from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { findSnapshotFileIds } from '~~/server/utils/space-shares/snapshot'

/**
 * What ends a share inside an organization, besides its author (BES-825). A
 * deleted chat or project deletes it by a foreign key.
 */

type DbClient = ReturnType<typeof useDb>

const {
  artifacts,
  artifactStorage,
  organizations,
  projectItems,
  spaceShareFiles,
  spaceShareMessages,
  spaceSharePeople,
  spaceShares,
} = schema

/**
 * Saved progress in the artifacts of colleagues and of projects (BES-826).
 * An item of a project has its number below zero, see `toItemStorageId`.
 */
function isProgressWithColleagues(
  organizationId: number | undefined,
): SQL | undefined {
  const ofOrganization = (table: typeof artifacts | typeof projectItems) => {
    return organizationId === undefined
      ? isNotNull(table.organizationId)
      : eq(table.organizationId, organizationId)
  }

  return sql`(${artifactStorage.artifactId} in (
    select -${projectItems.id} from ${projectItems}
    where ${ofOrganization(projectItems)}
  ) or ${artifactStorage.artifactId} in (
    select ${artifacts.id} from ${artifacts}
    where ${ofOrganization(artifacts)}
      and ${artifacts.userId} <> ${artifactStorage.viewerUserId}
  ))`
}

/**
 * One person in one organization, or everything of either: what they shared,
 * their place among the chosen people of others, and what they saved in the
 * artifacts of others.
 */
export async function deleteSpaceSharesOf(
  db: DbClient,
  owner:
    | { organizationId: number, userId?: number }
    | { organizationId?: undefined, userId: number },
): Promise<void> {
  const filter = (table: typeof spaceShares | typeof spaceSharePeople) => and(
    owner.organizationId === undefined
      ? undefined
      : eq(table.organizationId, owner.organizationId),
    owner.userId === undefined ? undefined : eq(table.userId, owner.userId),
  )

  await db.batch([
    db.delete(spaceShares).where(filter(spaceShares)),
    db.delete(spaceSharePeople).where(filter(spaceSharePeople)),
    db.delete(artifactStorage).where(and(
      isProgressWithColleagues(owner.organizationId),
      owner.userId === undefined
        ? undefined
        : eq(artifactStorage.viewerUserId, owner.userId),
    )),
  ])
}

/** Shares whose organization or artifact is gone, for the hourly sweep. */
export async function deleteOrphanedSpaceShares(db: DbClient): Promise<void> {
  await db.delete(spaceShares).where(or(
    notExists(db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, spaceShares.organizationId))),
    and(isNotNull(spaceShares.artifactId), notExists(db
      .select({ id: artifacts.id })
      .from(artifacts)
      .where(eq(artifacts.id, spaceShares.artifactId)))),
  ))
}

/** The items stay in their projects without the name of the person. */
export async function forgetPersonInProjectItems(
  db: DbClient,
  userId: number,
): Promise<void> {
  const keepsDate = { updatedAt: sql`${projectItems.updatedAt}` }

  await db.batch([
    db.update(projectItems)
      .set({ addedBy: sql`NULL`, ...keepsDate })
      .where(eq(projectItems.addedBy, userId)),
    db.update(projectItems)
      .set({ changedBy: sql`NULL`, ...keepsDate })
      .where(eq(projectItems.changedBy, userId)),
  ])
}

/**
 * Chats that go to another project, or out of one, close for the people of
 * the project before. At most 90 chats.
 */
export async function closeSharesWithOtherProject(
  db: DbClient,
  userId: number,
  chatIds: string[],
  projectId: string | null,
): Promise<void> {
  await db.delete(spaceShares).where(and(
    eq(spaceShares.userId, userId),
    eq(spaceShares.audience, 'project'),
    inArray(spaceShares.chatId, chatIds),
    projectId === null
      ? undefined
      : sql`not ${eq(spaceShares.projectId, projectId)}`,
  ))
}

/**
 * A message that its author deletes leaves the shared copy at once, with the
 * files that no other message of the copy shows.
 */
export async function deleteSharedMessage(
  db: DbClient,
  input: { userId: number, chatId: string, messageId: string },
): Promise<void> {
  const [share] = await db
    .select({ id: spaceShares.id })
    .from(spaceShares)
    .where(and(
      eq(spaceShares.chatId, input.chatId),
      eq(spaceShares.userId, input.userId),
    ))
    .limit(1)

  if (!share) {
    return
  }

  const deleted = await db.delete(spaceShareMessages)
    .where(and(
      eq(spaceShareMessages.shareId, share.id),
      eq(spaceShareMessages.messageId, input.messageId),
    ))
    .returning({ snapshotId: spaceShareMessages.snapshotId })

  for (const { snapshotId } of deleted) {
    const messages = await db
      .select({ parts: spaceShareMessages.parts })
      .from(spaceShareMessages)
      .where(and(
        eq(spaceShareMessages.shareId, share.id),
        eq(spaceShareMessages.snapshotId, snapshotId),
      ))
    const shownFileIds = new Set(await findSnapshotFileIds(
      db,
      input.userId,
      input.chatId,
      messages,
    ))
    const grants = await db
      .select({ id: spaceShareFiles.id, fileId: spaceShareFiles.fileId })
      .from(spaceShareFiles)
      .where(and(
        eq(spaceShareFiles.shareId, share.id),
        eq(spaceShareFiles.snapshotId, snapshotId),
      ))

    for (const grant of grants) {
      if (!shownFileIds.has(grant.fileId)) {
        await db.delete(spaceShareFiles)
          .where(eq(spaceShareFiles.id, grant.id))
      }
    }
  }
}
