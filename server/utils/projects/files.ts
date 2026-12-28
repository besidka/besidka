import type { AnyColumn, SQL } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { KnowledgeProjectScope } from '~~/server/utils/knowledge/access'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  extractLocalFileStorageKey,
  getPreferredFileExtension,
} from '#shared/utils/files'
import { withDerivedKeys } from '#shared/utils/office-files'
import { KNOWLEDGE_LIMITS } from '#shared/utils/project-knowledge-policy'
import * as schema from '~~/server/db/schema'
import {
  decodePublicId,
  encodePublicId,
} from '~~/server/utils/custom-db-types'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  getEffectiveRetentionDays,
} from '~~/server/utils/files/file-governance'
import { invalidateFileCache } from '~~/server/utils/files/convert-files-for-ai'
import {
  decodeKnowledgeProjectId,
  getKnowledgeRetentionExpiresAt,
  isFileNotLinkedToKnowledgeSql,
} from '~~/server/utils/knowledge/linked-files'
import {
  createOrganizationStorageFullError,
  loadOrganizationStorage,
  organizationStorageLimitSql,
  organizationStorageUsedBytesSql,
} from '~~/server/utils/organizations/storage'
import { createProjectNotFoundError } from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * The files of a project that belong to its organization (BES-823). Such a
 * file has `held_by_project_id`. It is in nobody's library and is found
 * through the project alone, so it stays when the person who added it leaves,
 * and nobody reaches it without the project. See "Files of a shared project"
 * in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

export type ProjectFileScope = Pick<
  KnowledgeProjectScope,
  'userId' | 'projectId' | 'isGiven'
>

/** An upload that no item of the project uses is deleted after a day. */
const UNUSED_FILE_TTL_MS = 24 * 60 * 60 * 1000
/** R2 takes 1,000 keys, and a file can have its text next to it. */
const FILES_PER_DELETE = 500

/** The original of an item: held by the project, or from the own library. */
export function isProjectOriginalFile(scope: ProjectFileScope): SQL {
  const { files } = schema

  return scope.isGiven
    ? sql`${files.heldByProjectId} = ${scope.projectId}`
    : sql`(${files.userId} = ${scope.userId}
      and ${isInReachableSpace(files)})`
}

/** Neither project knowledge nor an added item (BES-826) uses the file. */
function isNotLinked(): SQL {
  return isFileNotLinkedToKnowledgeSql(schema.files.id)
}

/** One parameter for any number of ids: D1 binds at most 100. */
function isOneOfIds(column: AnyColumn, ids: number[]): SQL {
  return sql`${column} in (
    select value from json_each(${JSON.stringify(ids)})
  )`
}

export interface HeldFileInput {
  name: string
  type: string
  size: number
  data: Uint8Array<ArrayBuffer> | ReadableStream
}

export interface HeldFile {
  id: string
  name: string
  size: number
  type: string
  expiresAt: Date | null
}

function createFileSaveError() {
  return createError({
    message: 'Failed to save the file',
    status: 500,
    fix: 'Try again in a moment.',
  })
}

async function deleteObjectQuietly(
  storageKey: string,
  logger: LoggerLike,
): Promise<void> {
  try {
    await useFileStorage().delete(storageKey)
  } catch (exception) {
    logger.set({
      attributes: {
        projectFiles: {
          operation: 'r2-rollback',
          storageKey,
          error: exceptionMessage(exception),
        },
      },
    })
  }
}

/**
 * Saves a file of the project. It expires after a day until an item uses it.
 * `isForGiving` is the copy that is made before the files are given to the
 * organization. The statement checks the storage of the organization, so
 * uploads at the same time cannot go over the limit together.
 */
export async function saveHeldFile(
  db: DbClient,
  project: { projectId: number, organizationId: number },
  input: HeldFileInput,
  logger: LoggerLike,
  { isForGiving = false } = {},
): Promise<HeldFile> {
  const { projectId, organizationId } = project
  const extension = getPreferredFileExtension(input.type)
  const storageKey = `${crypto.randomUUID()}.${extension}`
  const now = Date.now()
  const nowSeconds = Math.floor(now / 1000)
  const expiresAtSeconds = Math.floor((now + UNUSED_FILE_TTL_MS) / 1000)
  let saved: { id: number } | undefined

  try {
    await useFileStorage().put(storageKey, input.data, {
      httpMetadata: { contentType: input.type },
      customMetadata: { name: input.name },
    })
  } catch (exception) {
    logger.set({
      attributes: {
        projectFiles: {
          operation: 'r2-put',
          size: input.size,
          error: exceptionMessage(exception),
        },
      },
    })

    throw createFileSaveError()
  }

  try {
    [saved] = await db.all<{ id: number }>(sql`
      insert into files (
        created_at, updated_at, user_id, organization_id, storage_key, name,
        size, type, source, expires_at, held_by_project_id
      )
      select ${nowSeconds}, ${nowSeconds}, target.user_id,
        target.organization_id, ${storageKey}, ${input.name}, ${input.size},
        ${input.type}, 'upload', ${expiresAtSeconds}, target.id
      from projects as target
      where target.id = ${projectId}
        and target.organization_id = ${organizationId}
        ${isForGiving ? sql`` : sql`and target.files_given_at is not null`}
        and ${organizationStorageUsedBytesSql(organizationId)} + ${input.size}
          <= ${organizationStorageLimitSql(organizationId)}
      returning id
    `)
  } catch (exception) {
    logger.set({
      attributes: {
        projectFiles: {
          operation: 'db-insert',
          size: input.size,
          error: exceptionMessage(exception),
        },
      },
    })
    await deleteObjectQuietly(storageKey, logger)

    throw createFileSaveError()
  }

  if (!saved) {
    await deleteObjectQuietly(storageKey, logger)

    const storage = await loadOrganizationStorage(db, organizationId)

    throw storage.usedBytes + input.size > storage.totalBytes
      ? createOrganizationStorageFullError(storage)
      : createProjectNotFoundError()
  }

  return {
    id: encodePublicId(Number(saved.id)),
    name: input.name,
    size: input.size,
    type: input.type,
    expiresAt: new Date(expiresAtSeconds * 1000),
  }
}

/** Copies a file of a person into the project. The person keeps theirs. */
export async function copyFileToProject(
  db: DbClient,
  project: { projectId: number, organizationId: number },
  source: { storageKey: string, name: string, size: number, type: string },
  logger: LoggerLike,
  options: { isForGiving?: boolean } = {},
): Promise<HeldFile> {
  const object = await useFileStorage().get(source.storageKey)

  if (!object) {
    throw createError({
      message: `"${source.name}" could not be copied`,
      status: 409,
      why: 'The stored file is missing.',
      fix: 'Remove the file from the project and add it again.',
    })
  }

  return await saveHeldFile(
    db,
    project,
    { ...source, data: object.body },
    logger,
    options,
  )
}

/**
 * Deletes files that the project holds and no item uses any more, all of them
 * without `fileIds`. The rows expire first, so the hourly cleanup of expired
 * files finishes what fails here.
 */
export async function deleteUnusedHeldFiles(
  db: DbClient,
  input: { projectId: number, fileIds?: number[], logger: LoggerLike },
): Promise<number> {
  const { files } = schema
  const { projectId, fileIds, logger } = input

  if (fileIds?.length === 0) {
    return 0
  }

  const isUnused = and(
    sql`${files.heldByProjectId} = ${projectId}`,
    fileIds === undefined ? undefined : isOneOfIds(files.id, fileIds),
    isNotLinked(),
  )
  let deleted = 0

  try {
    const unused = await db
      .update(files)
      .set({ expiresAt: new Date() })
      .where(isUnused)
      .returning({ storageKey: files.storageKey })

    for (let start = 0; start < unused.length; start += FILES_PER_DELETE) {
      const storageKeys = unused
        .slice(start, start + FILES_PER_DELETE)
        .map(file => file.storageKey)

      await useFileStorage().delete(withDerivedKeys(storageKeys))

      for (const storageKey of storageKeys) {
        await invalidateFileCache(storageKey, logger)
      }

      await db.delete(files).where(and(
        isUnused,
        sql`${files.storageKey} in (
          select value from json_each(${JSON.stringify(storageKeys)})
        )`,
      ))
      deleted += storageKeys.length
    }
  } catch (exception) {
    logger.set({
      attributes: {
        projectFiles: {
          operation: 'delete',
          deleted,
          error: exceptionMessage(exception),
        },
      },
    })
  }

  return deleted
}

/** An upload that the person took back before an item used it. */
export async function deleteUnusedHeldFile(
  db: DbClient,
  projectId: number,
  fileId: number,
  logger: LoggerLike,
): Promise<boolean> {
  return await deleteUnusedHeldFiles(db, {
    projectId,
    fileIds: [fileId],
    logger,
  }) > 0
}

/**
 * For an item that its owner removed in the moment when the project gave its
 * files away. The owner removed it from a private project, so the file goes
 * back to the library, and a copy that was made for giving is deleted.
 */
export async function takeBackRemovedFiles(
  db: DbClient,
  input: {
    projectId: number
    ownerId: number
    fileIds: number[]
    logger: LoggerLike
  },
): Promise<void> {
  const { files } = schema
  const { projectId, ownerId, fileIds, logger } = input
  const isHeldWithoutItem = and(
    sql`${files.heldByProjectId} = ${projectId}`,
    isNotLinked(),
  )

  await db
    .update(files)
    .set({ heldByProjectId: sql`null` })
    .where(and(
      isHeldWithoutItem,
      eq(files.userId, ownerId),
      isOneOfIds(files.id, fileIds),
    ))

  const copies = await db
    .select({ id: files.id })
    .from(files)
    .where(and(isHeldWithoutItem, isNull(files.expiresAt)))

  await deleteUnusedHeldFiles(db, {
    projectId,
    fileIds: copies.map(copy => decodePublicId(copy.id)),
    logger,
  })
}

interface FileOfProject {
  id: number
  name: string
  size: number
  type: string
  storageKey: string
  isUsedElsewhere: number
}

export interface FilesGiving {
  /** Refuses the change when the files changed after they were read. */
  condition: SQL
  statements: (db: DbClient) => readonly [
    BatchItem<'sqlite'>, BatchItem<'sqlite'>, BatchItem<'sqlite'>,
    BatchItem<'sqlite'>,
  ]
  /** For after the batch, also when it changed nothing or failed. */
  deleteUnusedCopies: () => Promise<void>
}

const FILES_TO_COPY_LIMIT = 100

/** Another project has the file, or it is a document that Besidka made. */
function isUsedElsewhere(fileId: SQL, projectId: number): SQL {
  return sql`(exists (
    select 1 from project_knowledge_items as other_link
    where other_link.file_id = ${fileId}
      and other_link.project_id <> ${projectId}
  ) or exists (
    select 1 from documents as made_document
    where made_document.file_id = ${fileId}
  ))`
}

async function readLastMessageId(db: DbClient): Promise<number> {
  const [row] = await db.all<{ id: number }>(sql`
    select coalesce(max(id), 0) as "id" from messages
  `)

  return Number(row?.id ?? 0)
}

/** The files that the messages of a person show, in one pass over them. */
async function listStorageKeysInChats(
  db: DbClient,
  ownerId: number,
): Promise<Set<string>> {
  const url = sql`case when part.type = 'object' then coalesce(
    json_extract(part.value, '$.url'),
    json_extract(part.value, '$.data.url')
  ) end`
  const rows = await db.all<{ url: string }>(sql`
    select distinct ${url} as "url"
    from chats as own_chat
    inner join messages as own_message on own_message.chat_id = own_chat.id
    inner join json_each(own_message.parts) as part
    where own_chat.user_id = ${ownerId}
      and instr(own_message.parts, '/files/') > 0
      and ${url} like '/files/%'
  `)

  return new Set(rows.flatMap(({ url }) => {
    return extractLocalFileStorageKey(url) ?? []
  }))
}

async function listPersonalOriginals(
  db: DbClient,
  projectId: number,
): Promise<FileOfProject[]> {
  return await db.all<FileOfProject>(sql`
    select original.id as "id", original.name as "name",
      original.size as "size", original.type as "type",
      original.storage_key as "storageKey",
      ${isUsedElsewhere(sql`original.id`, projectId)} as "isUsedElsewhere"
    from files as original
    where original.held_by_project_id is null
      and original.id in (
        select file_id from project_knowledge_items
        where project_id = ${projectId} and file_id is not null
      )
  `)
}

/**
 * The files of a project become the organization's when its owner shares it
 * for the first time. A file moves out of the library of the owner. One that
 * the owner uses in another place as well, in a chat, in another project or as
 * a document, is copied first, so that place keeps it. Otherwise a colleague
 * could delete the attachment of a private chat. The returned statements go
 * into the batch that shares the project, after the statement that sets
 * `files_given_at`.
 */
export async function prepareFilesGiving(
  db: DbClient,
  project: { projectId: number, organizationId: number, ownerId: number },
  logger: LoggerLike,
): Promise<FilesGiving> {
  const { projectId, organizationId, ownerId } = project
  const lastMessageId = await readLastMessageId(db)
  const originals = await listPersonalOriginals(db, projectId)
  const keysInChats = originals.length > 0
    ? await listStorageKeysInChats(db, ownerId)
    : new Set<string>()
  const toCopy = originals.filter((original) => {
    return original.isUsedElsewhere || keysInChats.has(original.storageKey)
  })
  const [content] = await db.all<{ textBytes: number, items: number }>(sql`
    select coalesce(sum(text_bytes), 0) as "textBytes", count(*) as "items"
    from project_knowledge_items where project_id = ${projectId}
  `)
  const storage = await loadOrganizationStorage(db, organizationId)
  const addedBytes = originals.reduce((total, original) => {
    return total + original.size
  }, content?.textBytes ?? 0)

  if (addedBytes > 0 && storage.usedBytes + addedBytes > storage.totalBytes) {
    throw createOrganizationStorageFullError(storage)
  }

  const itemsCount = storage.items + (content?.items ?? 0)

  if (itemsCount > KNOWLEDGE_LIMITS.maxItemsPerOrganization) {
    throw createError({
      message: 'The shared projects of the organization have too many files',
      status: 422,
      why: `They would have ${itemsCount} files and notes, and an `
        + `organization can have ${KNOWLEDGE_LIMITS.maxItemsPerOrganization}.`,
      fix: 'Remove files or notes from this project or from shared projects.',
    })
  }

  if (toCopy.length > FILES_TO_COPY_LIMIT) {
    throw createError({
      message: 'Too many files of this project are used in your chats or '
        + 'other projects',
      status: 409,
      why: `${toCopy.length} files would have to be copied, and `
        + `${FILES_TO_COPY_LIMIT} can be copied at once.`,
      fix: 'Remove some of these files from this project, share it, and add '
        + 'them again.',
    })
  }

  const expiresAt = toCopy.length > 0
    ? getKnowledgeRetentionExpiresAt(await getEffectiveRetentionDays(ownerId))
    : null
  const expiresAtSeconds = expiresAt && Math.floor(expiresAt.getTime() / 1000)
  const copies: [originalId: number, copyId: number][] = []

  async function deleteUnusedCopies(): Promise<void> {
    await deleteUnusedHeldFiles(db, {
      projectId,
      fileIds: copies.map(([, copyId]) => copyId),
      logger,
    })
  }

  try {
    for (const original of toCopy) {
      const copy = await copyFileToProject(
        db,
        project,
        original,
        logger,
        { isForGiving: true },
      )

      copies.push([original.id, decodePublicId(copy.id)])
    }
  } catch (exception) {
    await deleteUnusedCopies()

    throw exception
  }

  const copiedIds = JSON.stringify(copies.map(([originalId]) => originalId))
  const isGiven = sql`exists (
    select 1 from projects as given_project
    where given_project.id = ${projectId}
      and given_project.files_given_at is not null
  )`

  return {
    condition: sql`(
      ${schema.projects.filesGivenAt} is null
      and not exists (
        select 1 from project_knowledge_items as uncopied
        where uncopied.project_id = ${projectId}
          and uncopied.file_id is not null
          and uncopied.file_id not in (
            select value from json_each(${copiedIds})
          )
          and (
            ${isUsedElsewhere(sql`uncopied.file_id`, projectId)}
            or exists (
              select 1 from messages as new_message
              inner join chats as own_chat
                on own_chat.id = new_message.chat_id
              inner join files as original
                on original.id = uncopied.file_id
              where new_message.id > ${lastMessageId}
                and own_chat.user_id = ${ownerId}
                and instr(new_message.parts, original.storage_key) > 0
            )
          )
      )
    )`,
    statements: db => [
      db.run(sql`
        update project_knowledge_items set file_id = (
          select json_extract(copy.value, '$[1]')
          from json_each(${JSON.stringify(copies)}) as copy
          where json_extract(copy.value, '$[0]')
            = project_knowledge_items.file_id
        )
        where project_id = ${projectId}
          and file_id in (select value from json_each(${copiedIds}))
          and ${isGiven}
      `),
      db.run(sql`
        update files set
          held_by_project_id = ${projectId},
          organization_id = ${organizationId},
          expires_at = null,
          origin_message_id = null
        where id in (
            select file_id from project_knowledge_items
            where project_id = ${projectId} and file_id is not null
          )
          and ${isGiven}
      `),
      // A file without a project expires like any other file of its owner.
      db.run(sql`
        update files set expires_at = ${expiresAtSeconds}
        where id in (select value from json_each(${copiedIds}))
          and expires_at is null
          and not exists (
            select 1 from project_knowledge_items as other_link
            where other_link.file_id = files.id
          )
          and ${isGiven}
      `),
      db.run(sql`
        delete from chat_share_files where file_id in (
          select id from files where held_by_project_id = ${projectId}
        )
      `),
    ],
    deleteUnusedCopies,
  }
}

/**
 * The files follow the project to its next owner, in the same batch. Their
 * `user_id` is only that owner, so no account takes them along when it is
 * deleted.
 */
export function moveFilesToOwner(
  db: DbClient,
  projectId: string,
  ownerId: number,
) {
  const { files, projectKnowledgeItems } = schema
  const internalId = decodeKnowledgeProjectId(projectId) ?? 0
  const isOwnerOfGiven = sql`exists (
    select 1 from projects as given_project
    where given_project.id = ${internalId}
      and given_project.user_id = ${ownerId}
      and given_project.files_given_at is not null
  )`

  return [
    db.update(projectKnowledgeItems)
      .set({
        userId: ownerId,
        updatedAt: sql`${projectKnowledgeItems.updatedAt}`,
      })
      .where(and(
        eq(projectKnowledgeItems.projectId, internalId),
        isOwnerOfGiven,
      )),
    db.update(files)
      .set({ userId: ownerId })
      .where(and(eq(files.heldByProjectId, projectId), isOwnerOfGiven)),
  ] as const
}
