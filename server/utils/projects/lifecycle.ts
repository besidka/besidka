import type { SQL } from 'drizzle-orm'
import { and, eq, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getEffectiveRetentionDays } from '~~/server/utils/files/file-governance'
import {
  decodeKnowledgeProjectId,
  unlinkKnowledgeProjectFiles,
} from '~~/server/utils/knowledge/linked-files'
import { purgeProjectKnowledgeForProject } from '~~/server/utils/knowledge/purge'
import {
  createProjectNotFoundError,
  isOpenProject,
  requireOpenProject,
} from '~~/server/utils/projects/access'
import { deleteUnusedHeldFiles } from '~~/server/utils/projects/files'
import {
  deleteSharedMemoryOf,
  deleteSharesOfProject,
} from '~~/server/utils/projects/share-cleanup'
import {
  findProjectState,
  saveProjectState,
} from '~~/server/utils/projects/state'
import { deleteProjectSkillsForProject } from '~~/server/utils/skills/project/pins'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

/**
 * Renames a project that the person can edit. The name is expected to be
 * trimmed and checked by the caller. A project that the person cannot open
 * reads as not found.
 */
export async function renameProject(
  db: DbClient,
  userId: number,
  projectId: string,
  name: string,
) {
  const project = await requireOpenProject(db, userId, projectId, 'edit')

  await db.update(schema.projects)
    .set({ name, updatedAt: new Date() })
    .where(and(
      eq(schema.projects.id, project.id),
      isOpenProject(schema.projects, userId, 'edit'),
    ))

  return { name }
}

/**
 * Pins or unpins a project for this person. The pin of a project that is
 * shared with them is in `project_states`, so nobody else sees it. With
 * `pinned` the state is set, so repeating the call changes nothing; without it
 * the current state is flipped (a web tab opened before the client sent the
 * state).
 */
export async function setProjectPinned(
  db: DbClient,
  userId: number,
  projectId: string,
  pinned?: boolean,
) {
  const project = await requireOpenProject(db, userId, projectId)
  const isOwner = project.role === 'owner'
  const currentPinnedAt = isOwner
    ? project.pinnedAt
    : (await findProjectState(db, userId, project.id))?.pinnedAt ?? null
  const shouldPin = pinned ?? !currentPinnedAt

  if (pinned !== undefined && shouldPin === Boolean(currentPinnedAt)) {
    return { pinnedAt: currentPinnedAt }
  }

  const pinnedAt = shouldPin ? new Date() : null

  if (!isOwner) {
    await saveProjectState(db, userId, project, { pinnedAt })

    return { pinnedAt }
  }

  await db.update(schema.projects)
    .set({ pinnedAt, updatedAt: new Date() })
    .where(and(
      eq(schema.projects.id, project.id),
      eq(schema.projects.userId, userId),
      isInReachableSpace(schema.projects),
    ))

  return { pinnedAt }
}

/**
 * Archives or restores an owned project. With `archived` the state is set;
 * without it the current state is flipped, as in `setProjectPinned()`.
 */
export async function setProjectArchived(
  db: DbClient,
  userId: number,
  projectId: string,
  archived?: boolean,
) {
  const project = await requireOpenProject(db, userId, projectId, 'owner')

  const shouldArchive = archived ?? !project.archivedAt

  if (archived !== undefined && shouldArchive === Boolean(project.archivedAt)) {
    return { archivedAt: project.archivedAt }
  }

  const archivedAt = shouldArchive ? new Date() : null

  await db.update(schema.projects)
    .set({ archivedAt, updatedAt: new Date() })
    .where(and(
      eq(schema.projects.id, project.id),
      eq(schema.projects.userId, userId),
      isInReachableSpace(schema.projects),
    ))

  return { archivedAt }
}

/**
 * Deletes an owned project. Its chats are kept and detached, the linked
 * library files get their retention expiry back, the row goes (cascading
 * knowledge items and project memory), the knowledge objects in R2 are
 * purged on a best-effort basis and the storage cache is invalidated.
 * The chats of the people it was shared with are detached too. Returns how
 * many chats of the owner were detached.
 */
export async function deleteProject(
  db: DbClient,
  userId: number,
  projectId: string,
  logger: LoggerLike,
) {
  const project = await requireOpenProject(db, userId, projectId, 'owner')
  const detachedChats = await db.update(schema.chats)
    .set({
      projectId: sql`NULL`,
      activityAt: new Date(),
    })
    .where(and(
      eq(schema.chats.projectId, project.id),
      eq(schema.chats.userId, userId),
      isInReachableSpace(schema.chats),
    ))
    .returning({ id: schema.chats.id })

  await deleteProjectRow(
    db,
    project.id,
    isOpenProject(schema.projects, userId, 'owner'),
    logger,
    [userId],
  )

  return { chatsDetached: detachedChats.length }
}

/**
 * Everything of a project but the chats of its owner, which go back to where
 * they were: the foreign key empties `chats.project_id`. A file that the
 * project holds for the organization is deleted (BES-823), and one of the
 * library of a person stays there. The text of the files can be in the R2
 * folder of an earlier owner. `isAllowed` is checked again by the statement
 * that deletes the row.
 */
export async function deleteProjectRow(
  db: DbClient,
  projectId: string,
  isAllowed: SQL | undefined,
  logger: LoggerLike,
  knownOwnerIds: number[] = [],
): Promise<void> {
  const internalProjectId = decodeKnowledgeProjectId(projectId)

  if (internalProjectId === null) {
    throw createProjectNotFoundError()
  }

  const items = schema.projectKnowledgeItems
  const [project] = await db
    .select({ storageUserId: schema.projects.knowledgeStorageUserId })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .limit(1)
  const owners = await db
    .selectDistinct({ userId: items.userId })
    .from(items)
    .where(eq(items.projectId, internalProjectId))
  const ownerIds = [...new Set([
    ...knownOwnerIds,
    ...owners.map(owner => owner.userId),
  ])]

  for (const userId of ownerIds) {
    await unlinkKnowledgeProjectFiles({
      userId,
      projectId: internalProjectId,
      retentionDays: await getEffectiveRetentionDays(userId),
    })
  }

  const [deleted] = await db.delete(schema.projects)
    .where(and(eq(schema.projects.id, projectId), isAllowed))
    .returning({ id: schema.projects.id })

  if (!deleted) {
    throw createProjectNotFoundError()
  }

  await db.batch([
    ...deleteSharesOfProject(db, projectId),
    deleteSharedMemoryOf(db, projectId),
  ])

  const projectSkillsDeleted = await deleteProjectSkillsForProject(
    db,
    projectId,
  )

  logger.set({
    attributes: { skills: { projectPinsDeleted: projectSkillsDeleted } },
  })

  await deleteUnusedHeldFiles(db, { projectId: internalProjectId, logger })

  const storageUserIds = new Set([
    ...ownerIds,
    ...(project?.storageUserId ? [project.storageUserId] : []),
  ])

  for (const userId of storageUserIds) {
    await purgeDeletedProjectFiles(userId, internalProjectId, logger)
    await invalidateStorageCache(userId, logger)
  }
}

async function purgeDeletedProjectFiles(
  userId: number,
  internalProjectId: number,
  logger: LoggerLike,
): Promise<void> {
  try {
    const purgeResult = await purgeProjectKnowledgeForProject(
      userId,
      internalProjectId,
    )

    logger.set({
      attributes: {
        knowledgePurge: {
          objectsDeleted: purgeResult.objectsDeleted,
          batches: purgeResult.batches,
        },
      },
    })
  } catch (exception) {
    logger.set({
      attributes: {
        knowledgePurge: {
          failed: true,
          error: exceptionMessage(exception),
        },
      },
    })
  }
}
