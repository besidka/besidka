import { and, eq, inArray, notExists, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { findSnapshotFileIds } from '~~/server/utils/space-shares/snapshot'

/**
 * What ends a share inside an organization, besides its author (BES-825). A
 * deleted chat or project deletes it by a foreign key.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizations,
  spaceShareFiles,
  spaceShareMessages,
  spaceSharePeople,
  spaceShares,
} = schema

/**
 * One person in one organization, or everything of either: what they shared,
 * and their place among the chosen people of others.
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
  ])
}

/** Shares whose organization is gone, for the hourly sweep. */
export async function deleteOrphanedSpaceShares(db: DbClient): Promise<void> {
  await db.delete(spaceShares).where(notExists(db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, spaceShares.organizationId))))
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
