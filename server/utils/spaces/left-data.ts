import type { AnyColumn, SQL } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { withDerivedKeys } from '#shared/utils/office-files'
import {
  and, eq, exists, inArray, isNotNull, isNull, lte, notExists, or,
} from 'drizzle-orm'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import * as schema from '~~/server/db/schema'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import {
  deleteArtifactsByInternalIds,
  detachArtifactsFromChats,
} from '~~/server/utils/artifacts/store'
import {
  deleteAutoWebSearchFeedbackForChats,
} from '~~/server/utils/chats/auto-web-search-feedback'
import {
  cleanupConnectorsForDeletedChats,
} from '~~/server/utils/connectors/cleanup'
import {
  cleanupDocumentsForDeletedChats,
  cleanupDocumentsForDeletedFiles,
} from '~~/server/utils/documents/cleanup'
import { invalidateFileCache } from '~~/server/utils/files/convert-files-for-ai'
import {
  decodeKnowledgeProjectId,
} from '~~/server/utils/knowledge/linked-files'
import {
  purgeProjectKnowledgeForProject,
} from '~~/server/utils/knowledge/purge'
import { detachChatsFromMemory } from '~~/server/utils/memory/chat-deletion'
import { deleteUnusedHeldFiles } from '~~/server/utils/projects/files'
import {
  deleteSharedMemoryOf,
  deleteSharesOfProject,
  isPrivateProject,
} from '~~/server/utils/projects/share-cleanup'
import { cancelResearchRuns } from '~~/server/utils/research/cancel'
import { removeChatsFromSearchIndex } from '~~/server/utils/search/index-writer'
import { cleanupSkillsForDeletedChats } from '~~/server/utils/skills/cleanup'
import {
  deleteProjectSkillsForProject,
} from '~~/server/utils/skills/project/pins'
import { isLibraryFile } from '~~/server/utils/spaces/filters'
import {
  cleanupToolApprovalsForDeletedChats,
} from '~~/server/utils/tool-approval/cleanup'
import { deleteVoiceCallsForChats } from '~~/server/utils/voice-chat/calls'

type DbClient = ReturnType<typeof useDb>

/**
 * What one person has in one organization that they are no longer a member
 * of, or that does not exist any more.
 */
export interface LeftDataOwner {
  organizationId: number
  userId: number
}

export interface LeftDataBatch {
  chats: number
  projects: number
  artifacts: number
  files: number
  memoryEntries: number
  hasMore: boolean
}

interface SpaceTable {
  organizationId: AnyColumn
  userId: AnyColumn
}

const CHATS_PER_BATCH = 20
const PROJECTS_PER_BATCH = 20
const ARTIFACTS_PER_BATCH = 50
const FILES_PER_BATCH = 90

/**
 * Checked again in every statement, so nothing is deleted once the person
 * is back in the organization.
 */
function isLeftBy(db: DbClient, table: SpaceTable, owner: LeftDataOwner) {
  const { organizationMembers } = schema

  return and(
    eq(table.organizationId, owner.organizationId),
    eq(table.userId, owner.userId),
    notExists(db
      .select({ id: organizationMembers.id })
      .from(organizationMembers)
      .where(and(
        eq(organizationMembers.organizationId, owner.organizationId),
        eq(organizationMembers.userId, owner.userId),
      ))),
  )
}

/** An artifact under a legal hold stays until the hold ends. */
function isArtifactDeletable(now: Date): SQL | undefined {
  return or(
    isNull(schema.artifacts.legalHoldUntil),
    lte(schema.artifacts.legalHoldUntil, now),
  )
}

async function deleteLeftChats(
  db: DbClient,
  owner: LeftDataOwner,
  logger: LoggerLike,
): Promise<number> {
  const { userId } = owner
  const chats = await db
    .select({ id: schema.chats.id })
    .from(schema.chats)
    .where(isLeftBy(db, schema.chats, owner))
    .limit(CHATS_PER_BATCH)
  const chatIds = chats.map(chat => chat.id)

  if (chatIds.length === 0) {
    return 0
  }

  await cancelResearchRuns(db, { userId, chatIds }, logger)
  await detachChatsFromMemory({ db, userId, chatIds, logger })
  await detachArtifactsFromChats({ db, userId, chatIds })
  await removeChatsFromSearchIndex({
    db,
    userId,
    chatIds,
    logger,
    stage: 'chat-delete-left',
  })
  await db.delete(schema.chats).where(and(
    isLeftBy(db, schema.chats, owner),
    inArray(schema.chats.id, chatIds),
  ))
  await cleanupDocumentsForDeletedChats(db, { userId, chatIds, logger })
  await cleanupSkillsForDeletedChats(db, { userId, chatIds, logger })
  await cleanupConnectorsForDeletedChats(db, { userId, chatIds, logger })
  await cleanupToolApprovalsForDeletedChats(db, { userId, chatIds, logger })
  await deleteAutoWebSearchFeedbackForChats(db, userId, chatIds)
  await deleteVoiceCallsForChats(db, userId, chatIds, logger)

  return chatIds.length
}

function isOrganizationGone(db: DbClient, owner: LeftDataOwner) {
  const { organizations } = schema

  return notExists(db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.id, owner.organizationId)))
}

/**
 * A project that is shared stays for its people, until an owner of the
 * organization names a new owner or deletes it, or the organization is gone
 * (BES-818).
 */
function isDeletableProject(db: DbClient, owner: LeftDataOwner) {
  return and(
    isLeftBy(db, schema.projects, owner),
    or(isPrivateProject(), isOrganizationGone(db, owner)),
  )
}

/** The files of a shared project go with the project (BES-823). */
function isDeletableFile(db: DbClient, owner: LeftDataOwner) {
  return and(
    isLeftBy(db, schema.files, owner),
    or(isLibraryFile(), isOrganizationGone(db, owner)),
  )
}

async function deleteLeftProjects(
  db: DbClient,
  owner: LeftDataOwner,
  logger: LoggerLike,
): Promise<number> {
  const projects = await db
    .select({
      id: schema.projects.id,
      storageUserId: schema.projects.knowledgeStorageUserId,
    })
    .from(schema.projects)
    .where(isDeletableProject(db, owner))
    .limit(PROJECTS_PER_BATCH)

  for (const project of projects) {
    const items = schema.projectKnowledgeItems
    const internalId = decodeKnowledgeProjectId(project.id)

    if (internalId !== null) {
      const fileOwners = await db
        .selectDistinct({ userId: items.userId })
        .from(items)
        .where(eq(items.projectId, internalId))
      const userIds = new Set([
        owner.userId,
        ...(project.storageUserId ? [project.storageUserId] : []),
        ...fileOwners.map(fileOwner => fileOwner.userId),
      ])

      for (const userId of userIds) {
        await purgeProjectKnowledgeForProject(userId, internalId)
      }
    }

    await deleteProjectSkillsForProject(db, project.id)
    await db.batch([
      db.delete(schema.projects).where(and(
        isDeletableProject(db, owner),
        eq(schema.projects.id, project.id),
      )),
      ...deleteSharesOfProject(db, project.id),
      deleteSharedMemoryOf(db, project.id),
    ])

    if (internalId !== null) {
      await deleteUnusedHeldFiles(db, { projectId: internalId, logger })
    }
  }

  return projects.length
}

async function deleteLeftArtifacts(
  db: DbClient,
  owner: LeftDataOwner,
  logger: LoggerLike,
): Promise<number> {
  const now = new Date()
  const space = isLeftBy(db, schema.artifacts, owner)
  const artifacts = await db
    .select({ id: schema.artifacts.id })
    .from(schema.artifacts)
    .where(and(space, isArtifactDeletable(now)))
    .limit(ARTIFACTS_PER_BATCH)

  if (artifacts.length === 0) {
    return 0
  }

  const { deletedIds } = await deleteArtifactsByInternalIds({
    db,
    storage: useArtifactBlobStore(),
    userId: owner.userId,
    space,
    internalIds: artifacts.map(artifact => artifact.id),
    now,
    logger,
  })

  return deletedIds.length
}

async function deleteLeftFiles(
  db: DbClient,
  owner: LeftDataOwner,
  logger: LoggerLike,
): Promise<number> {
  const files = await db
    .select({ id: schema.files.id, storageKey: schema.files.storageKey })
    .from(schema.files)
    .where(isDeletableFile(db, owner))
    .limit(FILES_PER_BATCH)

  if (files.length === 0) {
    return 0
  }

  const fileIds = files.map(file => file.id)
  const storageKeys = files.map(file => file.storageKey)

  await useFileStorage().delete(withDerivedKeys(storageKeys))

  for (const storageKey of storageKeys) {
    await invalidateFileCache(storageKey, logger)
  }

  await db.delete(schema.files).where(and(
    isDeletableFile(db, owner),
    inArray(schema.files.id, fileIds),
  ))
  await cleanupDocumentsForDeletedFiles(db, {
    userId: owner.userId,
    fileIds,
    logger,
  })

  return files.length
}

/**
 * The person's memory in the organization, and their notes in its projects
 * (BES-792, BES-824). What they added to the shared memory of a project is
 * the project's and stays. There are never more than a few hundred entries.
 */
async function deleteLeftMemory(
  db: DbClient,
  owner: LeftDataOwner,
): Promise<number> {
  const { memoryBackfillJobs, memoryEntries, projects } = schema
  const [accountEntries, projectNotes] = await db.batch([
    db.delete(memoryEntries)
      .where(isLeftBy(db, memoryEntries, owner))
      .returning({ id: memoryEntries.id }),
    db.delete(memoryEntries)
      .where(and(
        eq(memoryEntries.userId, owner.userId),
        exists(db
          .select({ id: projects.id })
          .from(projects)
          .where(and(
            eq(projects.id, memoryEntries.projectId),
            isLeftBy(db, {
              organizationId: projects.organizationId,
              userId: memoryEntries.userId,
            }, owner),
          ))),
      ))
      .returning({ id: memoryEntries.id }),
    db.delete(memoryBackfillJobs)
      .where(isLeftBy(db, memoryBackfillJobs, owner)),
  ])

  return accountEntries.length + projectNotes.length
}

/**
 * Deletes one part of the data that a former member left in an organization.
 * Call it until `hasMore` is false. The normal deletion of a chat or a
 * project works for its owner only, who cannot reach these rows any more.
 *
 * The chats go first, so a project or a file is never missing from a chat
 * that can still come back with its owner.
 */
export async function deleteLeftDataBatch(
  db: DbClient,
  owner: LeftDataOwner,
  logger: LoggerLike,
): Promise<LeftDataBatch> {
  const batch: LeftDataBatch = {
    chats: await deleteLeftChats(db, owner, logger),
    projects: 0,
    artifacts: 0,
    files: 0,
    memoryEntries: 0,
    hasMore: true,
  }

  if (batch.chats === CHATS_PER_BATCH) {
    return batch
  }

  batch.projects = await deleteLeftProjects(db, owner, logger)
  batch.artifacts = await deleteLeftArtifacts(db, owner, logger)
  batch.files = await deleteLeftFiles(db, owner, logger)
  batch.memoryEntries = await deleteLeftMemory(db, owner)
  batch.hasMore = batch.projects === PROJECTS_PER_BATCH
    || batch.artifacts === ARTIFACTS_PER_BATCH
    || batch.files === FILES_PER_BATCH

  await invalidateStorageCache(owner.userId, logger)

  return batch
}

/** Everybody who left something in an organization that is deleted. */
export async function findDeletedOrganizationsData(
  db: DbClient,
  limit: number,
): Promise<LeftDataOwner[]> {
  const now = new Date()
  const {
    artifacts, chats, files, memoryEntries, organizations, projects,
  } = schema
  const orphans = (table: SpaceTable) => {
    return and(
      isNotNull(table.organizationId),
      notExists(db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, table.organizationId))),
    )
  }
  const found = await db.batch([
    db.selectDistinct({
      organizationId: chats.organizationId,
      userId: chats.userId,
    }).from(chats).where(orphans(chats)).limit(limit),
    db.selectDistinct({
      organizationId: projects.organizationId,
      userId: projects.userId,
    }).from(projects).where(orphans(projects)).limit(limit),
    db.selectDistinct({
      organizationId: artifacts.organizationId,
      userId: artifacts.userId,
    }).from(artifacts).where(and(
      orphans(artifacts),
      isArtifactDeletable(now),
    )).limit(limit),
    db.selectDistinct({
      organizationId: files.organizationId,
      userId: files.userId,
    }).from(files).where(orphans(files)).limit(limit),
    db.selectDistinct({
      organizationId: memoryEntries.organizationId,
      userId: memoryEntries.userId,
    }).from(memoryEntries).where(orphans(memoryEntries)).limit(limit),
  ])
  const owners = new Map<string, LeftDataOwner>()

  for (const { organizationId, userId } of found.flat()) {
    if (organizationId !== null) {
      owners.set(`${organizationId}:${userId}`, { organizationId, userId })
    }
  }

  return [...owners.values()].slice(0, limit)
}
