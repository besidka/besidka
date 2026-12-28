import type { SQL } from 'drizzle-orm'
import type {
  ProjectItem,
  ProjectItemList,
  ProjectItemPage,
  SpaceItemCopy,
} from '#shared/types/space-sharing.d'
import type {
  ArtifactKind,
  ArtifactVersionContent,
} from '#shared/utils/artifacts'
import type { DocumentFormat } from '#shared/utils/documents'
import type { SpaceItemKind } from '#shared/utils/space-sharing'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { HeldFile } from '~~/server/utils/projects/files'
import type { SpaceItemRef } from '~~/server/utils/space-shares/items'
import type { SourceItem } from '~~/server/utils/space-shares/source-item'
import { and, desc, eq, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { createError } from 'evlog'
import { DOCUMENT_MEDIA_TYPES } from '#shared/utils/documents'
import { hasProjectRole } from '#shared/utils/project-sharing'
import { PROJECT_ITEMS_LIMIT } from '#shared/utils/space-sharing'
import * as schema from '~~/server/db/schema'
import { useArtifactBlobStore } from '~~/server/utils/artifacts/blob-store'
import {
  encodeArtifactId,
  readArtifactVersionForShare,
} from '~~/server/utils/artifacts/store'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { readDocumentSpec } from '~~/server/utils/documents/store'
import { parseStoredSpec } from '~~/server/utils/documents/stored-spec'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { isOpenProject, requireOpenProject } from '~~/server/utils/projects/access'
import {
  copyFileToProject,
  deleteUnusedHeldFiles,
  saveHeldFile,
} from '~~/server/utils/projects/files'
import {
  copyArtifactFor,
  copyDocumentFor,
  readStoredFile,
} from '~~/server/utils/space-shares/item-copies'
import {
  decodeProjectItemId,
  encodeProjectItemId,
  toItemStorageId,
} from '~~/server/utils/space-shares/project-item-id'
import { assertSharingAllowed } from '~~/server/utils/space-shares/people'
import { loadSourceItem } from '~~/server/utils/space-shares/source-item'

/**
 * Artifacts and documents that people add to a shared project (BES-826). The
 * item belongs to the project: everybody who can open the project reads it,
 * and everybody who can edit the project replaces or deletes it. Its content
 * is a held file, so it follows the project to a new owner, counts toward the
 * storage of the organization, and goes with the project. See "Documents and
 * artifacts of a project" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

/** Refuses when the organization turned this kind off. */
export type RequireSpaceItem = (
  kind: SpaceItemKind,
  organizationId: number,
) => Promise<void>

type ProjectItemRow = typeof schema.projectItems.$inferSelect

interface ProjectPlace {
  projectId: number
  organizationId: number
}

interface HeldContent {
  file: HeldFile
  spec: HeldFile | null
}

interface OpenProjectItem {
  item: ProjectItemRow
  projectName: string
  addedByName: string | null
  storageKey: string
  fileName: string
  size: number
  specStorageKey: string | null
}

const SOURCE_TEXT_TYPE = 'text/plain'
const SPEC_TYPE = 'application/json'
const { artifacts, files, projectItems, projects, users } = schema

export function createProjectItemNotFoundError() {
  return createError({
    message: 'This is not in the project any more',
    status: 404,
    why: 'Somebody deleted it, or the project is not shared with you.',
  })
}

/** The site took down the original, or this copy of it. */
function isTakenDown(): SQL {
  return sql`(${projectItems.takedownAt} is not null or exists (
    select 1 from ${artifacts}
    where ${artifacts.id} = ${projectItems.sourceArtifactId}
      and ${artifacts.takedownAt} is not null
  ))`
}

export async function listProjectItems(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<ProjectItemList> {
  const project = await requireOpenProject(db, userId, projectId)
  const changer = alias(users, 'changer')
  const rows = await db
    .select({
      id: projectItems.id,
      kind: projectItems.kind,
      format: projectItems.format,
      title: projectItems.title,
      revision: projectItems.revision,
      updatedAt: projectItems.updatedAt,
      size: files.size,
      addedByName: sql<string | null>`${users.name}`.as('added_by_name'),
      changedByName: sql<string | null>`${changer.name}`.as('changed_by_name'),
      isTakenDown: sql<number>`${isTakenDown()}`
        .mapWith(Number)
        .as('is_taken_down'),
    })
    .from(projectItems)
    .innerJoin(files, eq(files.id, projectItems.fileId))
    .leftJoin(users, eq(users.id, projectItems.addedBy))
    .leftJoin(changer, eq(changer.id, projectItems.changedBy))
    .where(and(
      eq(projectItems.projectId, project.id),
      eq(files.heldByProjectId, project.id),
    ))
    .orderBy(desc(projectItems.updatedAt), desc(projectItems.id))
    .limit(PROJECT_ITEMS_LIMIT)

  return {
    canChange: hasProjectRole(project.role, 'edit'),
    items: rows.map((row): ProjectItem => {
      return {
        ...row,
        id: encodeProjectItemId(row.id),
        format: row.format as ProjectItem['format'],
        updatedAt: row.updatedAt.toISOString(),
        isTakenDown: row.isTakenDown === 1,
      }
    }),
  }
}

/** Null for a person who cannot open the project now. */
export async function findOpenProjectItem(
  db: DbClient,
  userId: number,
  itemId: string,
): Promise<OpenProjectItem | null> {
  const internalId = decodeProjectItemId(itemId)

  if (internalId === null) {
    return null
  }

  const specFiles = alias(files, 'spec_files')
  const [row] = await db
    .select({
      item: projectItems,
      projectName: projects.name,
      addedByName: sql<string | null>`${users.name}`.as('added_by_name'),
      storageKey: files.storageKey,
      fileName: files.name,
      size: files.size,
      specStorageKey: sql<string | null>`${specFiles.storageKey}`
        .as('spec_storage_key'),
    })
    .from(projectItems)
    .innerJoin(projects, and(
      eq(projects.id, projectItems.projectId),
      isOpenProject(projects, userId),
    ))
    .innerJoin(files, and(
      eq(files.id, projectItems.fileId),
      eq(files.heldByProjectId, projectItems.projectId),
    ))
    .leftJoin(specFiles, and(
      eq(specFiles.id, projectItems.specFileId),
      eq(specFiles.heldByProjectId, projectItems.projectId),
    ))
    .leftJoin(users, eq(users.id, projectItems.addedBy))
    .where(and(eq(projectItems.id, internalId), sql`not ${isTakenDown()}`))
    .limit(1)

  return row ?? null
}

async function requireOpenProjectItem(
  db: DbClient,
  userId: number,
  itemId: string,
): Promise<OpenProjectItem> {
  const opened = await findOpenProjectItem(db, userId, itemId)

  if (!opened) {
    throw createProjectItemNotFoundError()
  }

  return opened
}

async function readText(storageKey: string): Promise<string> {
  return new TextDecoder().decode(await readStoredFile(storageKey))
}

/** The same answer as for a version of an artifact, for the same viewer. */
export async function readProjectItemSource(
  db: DbClient,
  userId: number,
  itemId: string,
): Promise<ArtifactVersionContent & { organizationId: number }> {
  const { item, storageKey, size } = await requireOpenProjectItem(
    db,
    userId,
    itemId,
  )

  if (item.kind !== 'artifact') {
    throw createProjectItemNotFoundError()
  }

  return {
    organizationId: item.organizationId,
    artifactId: itemId,
    kind: item.format as ArtifactKind,
    title: item.title,
    version: item.revision,
    content: await readText(storageKey),
    sizeBytes: size,
    createdAt: item.updatedAt.toISOString(),
  }
}

export async function readProjectItem(
  db: DbClient,
  userId: number,
  itemId: string,
): Promise<ProjectItemPage> {
  const opened = await requireOpenProjectItem(db, userId, itemId)
  const { item, storageKey, fileName, size, specStorageKey } = opened

  return {
    id: itemId,
    title: item.title,
    projectId: item.projectId,
    projectName: opened.projectName,
    organizationId: item.organizationId,
    addedByName: opened.addedByName,
    updatedAt: item.updatedAt.toISOString(),
    content: item.kind === 'artifact'
      ? {
        kind: 'artifact',
        artifactId: itemId,
        artifactKind: item.format as ArtifactKind,
        version: item.revision,
      }
      : {
        kind: 'document',
        format: item.format as DocumentFormat,
        version: item.revision,
        file: { storageKey, name: fileName, size },
        spec: specStorageKey === null || item.format === 'pdf'
          ? null
          : parseStoredSpec(await readText(specStorageKey)) ?? null,
      },
  }
}

/**
 * Only the file of a document opens by its address, and not while the
 * organization has documents turned off. The source of an artifact or a
 * document is read through the item. Other files of the project stay open.
 */
export async function isProjectItemFileClosed(
  db: Pick<DbClient, 'select'>,
  file: { id: string, organizationId: number | null },
): Promise<boolean> {
  if (file.organizationId === null) {
    return false
  }

  const [item] = await db
    .select({ kind: projectItems.kind, fileId: projectItems.fileId })
    .from(projectItems)
    .where(and(
      eq(projectItems.organizationId, file.organizationId),
      or(
        eq(projectItems.fileId, file.id),
        eq(projectItems.specFileId, file.id),
      ),
    ))
    .limit(1)

  if (!item) {
    return false
  }

  if (item.kind === 'artifact' || item.fileId !== file.id) {
    return true
  }

  return isFeatureGroupOff(
    await loadOrganizationPolicy(db, file.organizationId),
    'documents',
  )
}

/** A private copy of the person, which the project does not see. */
export async function copyProjectItem(
  db: DbClient,
  userId: number,
  itemId: string,
  logger: LoggerLike,
  requireItem: RequireSpaceItem,
): Promise<SpaceItemCopy> {
  const { item, storageKey, specStorageKey } = await requireOpenProjectItem(
    db,
    userId,
    itemId,
  )
  const owner = { userId, organizationId: item.organizationId }

  await requireItem(item.kind, item.organizationId)

  if (item.kind === 'artifact') {
    return await copyArtifactFor(
      db,
      owner,
      {
        kind: item.format as ArtifactKind,
        title: item.title,
        content: await readText(storageKey),
        googleDerived: false,
      },
      logger,
    )
  }

  return await copyDocumentFor(
    db,
    owner,
    {
      format: item.format as DocumentFormat,
      title: item.title,
      storageKey,
      specJson: specStorageKey === null
        ? null
        : await readText(specStorageKey),
      aiGenerated: item.aiGenerated,
      googleDerived: false,
    },
    logger,
  )
}

async function requireItemProject(
  db: DbClient,
  userId: number,
  projectId: string,
) {
  const project = await requireOpenProject(db, userId, projectId, 'edit')

  if (
    project.organizationId === null
    || project.audience === null
    || project.filesGivenAt === null
  ) {
    throw createError({
      message: 'This project is private',
      status: 409,
      why: 'Artifacts and documents are added for the people of a project.',
      fix: 'Share the project first.',
    })
  }

  await assertSharingAllowed(db, project.organizationId)

  return { ...project, organizationId: project.organizationId }
}

async function saveContent(
  db: DbClient,
  userId: number,
  project: ProjectPlace,
  source: SourceItem,
  logger: LoggerLike,
): Promise<HeldContent> {
  if (source.kind === 'artifact') {
    const { content } = await readArtifactVersionForShare({
      db,
      storage: useArtifactBlobStore(),
      chatOwnerUserId: userId,
      artifactId: encodeArtifactId(source.artifactId),
      version: source.version,
      referencedTitle: source.title,
    })
    const data = new TextEncoder().encode(content)

    return {
      file: await saveHeldFile(db, project, {
        name: source.title,
        type: SOURCE_TEXT_TYPE,
        size: data.byteLength,
        data,
      }, logger),
      spec: null,
    }
  }

  const file = await copyFileToProject(
    db,
    project,
    { ...source.file, type: DOCUMENT_MEDIA_TYPES[source.format] },
    logger,
  )
  const specJson = source.specR2Key === null
    ? null
    : await readDocumentSpec(source.specR2Key)

  if (specJson === null) {
    return { file, spec: null }
  }

  const data = new TextEncoder().encode(specJson)

  try {
    return {
      file,
      spec: await saveHeldFile(db, project, {
        name: source.title,
        type: SPEC_TYPE,
        size: data.byteLength,
        data,
      }, logger),
    }
  } catch (exception) {
    await deleteUnusedHeldFiles(db, {
      projectId: project.projectId,
      fileIds: [decodePublicId(file.id)],
      logger,
    })

    throw exception
  }
}

/** The person can still change the project, and it still takes items. */
function canChangeItems(userId: number): SQL {
  return sql`(${projects.audience} is not null
    and ${projects.filesGivenAt} is not null
    and ${isOpenProject(projects, userId, 'edit')})`
}

function toFileIds(fileIds: (string | null | undefined)[]): number[] {
  return fileIds.flatMap(fileId => fileId ? [decodePublicId(fileId)] : [])
}

function insertItem(
  db: DbClient,
  userId: number,
  projectId: number,
  source: SourceItem,
  held: HeldContent,
) {
  const now = Math.floor(Date.now() / 1000)

  return db.run(sql`
    insert into ${projectItems} (
      created_at, updated_at, organization_id, project_id, kind, format,
      title, revision, file_id, spec_file_id, ai_generated, source_key,
      source_artifact_id, added_by, changed_by
    )
    select ${now}, ${now}, ${projects.organizationId}, ${projects.id},
      ${source.kind}, ${source.format}, ${source.title}, 1,
      ${decodePublicId(held.file.id)},
      ${held.spec ? decodePublicId(held.spec.id) : null},
      ${Number(source.aiGenerated)}, ${source.sourceKey},
      ${source.kind === 'artifact' ? source.artifactId : null},
      ${userId}, ${userId}
    from ${projects}
    where ${projects.id} = ${projectId}
      and ${canChangeItems(userId)}
      and (
        select count(*) from ${projectItems}
        where ${projectItems.projectId} = ${projectId}
      ) < ${PROJECT_ITEMS_LIMIT}
  `)
}

function replaceItem(
  db: DbClient,
  userId: number,
  current: ProjectItemRow,
  source: SourceItem,
  held: HeldContent,
) {
  return db.update(projectItems)
    .set({
      format: source.format,
      title: source.title,
      revision: current.revision + 1,
      fileId: held.file.id,
      specFileId: held.spec?.id ?? sql`NULL`,
      aiGenerated: source.aiGenerated,
      sourceKey: source.sourceKey,
      sourceArtifactId: source.kind === 'artifact' ? source.artifactId : null,
      takedownAt: null,
      changedBy: userId,
    })
    .where(and(
      eq(projectItems.id, current.id),
      eq(projectItems.projectId, current.projectId),
      eq(projectItems.fileId, current.fileId),
      sql`exists (
        select 1 from ${projects}
        where ${projects.id} = ${projectItems.projectId}
          and ${canChangeItems(userId)}
      )`,
    ))
}

async function findReplacedItem(
  db: DbClient,
  projectId: string,
  source: SourceItem,
  itemId: string,
): Promise<ProjectItemRow> {
  const internalId = decodeProjectItemId(itemId)
  const [item] = internalId === null
    ? []
    : await db
      .select()
      .from(projectItems)
      .where(and(
        eq(projectItems.id, internalId),
        eq(projectItems.projectId, projectId),
        eq(projectItems.kind, source.kind),
      ))
      .limit(1)

  if (!item) {
    throw createProjectItemNotFoundError()
  }

  return item
}

/**
 * Adds a copy of the newest version to the project, or puts it in the place
 * of an item that is there. The original and its chat stay private. A copy
 * that ends up without an item is deleted.
 */
export async function addProjectItem(
  db: DbClient,
  userId: number,
  projectId: string,
  input: SpaceItemRef & { replaces?: string },
  logger: LoggerLike,
): Promise<ProjectItemList> {
  const project = await requireItemProject(db, userId, projectId)
  const source = await loadSourceItem(db, userId, input.kind, input.id)

  if (source.organizationId !== project.organizationId) {
    throw createError({
      message: 'The project belongs to another organization',
      status: 409,
    })
  }

  if (source.googleDerivedAt) {
    throw createError({
      message: `This ${source.kind} holds Google content`,
      status: 409,
      why: 'Content from Google Drive, Calendar or Gmail cannot be given to '
        + 'the organization.',
      fix: 'Show it to the people of the project instead.',
    })
  }

  const internalProjectId = decodePublicId(project.id)
  const current = input.replaces === undefined
    ? null
    : await findReplacedItem(db, project.id, source, input.replaces)
  const held = await saveContent(
    db,
    userId,
    { projectId: internalProjectId, organizationId: project.organizationId },
    source,
    logger,
  )
  const heldIds = toFileIds([held.file.id, held.spec?.id])

  try {
    await db.batch([
      current
        ? replaceItem(db, userId, current, source, held)
        : insertItem(db, userId, internalProjectId, source, held),
      db.run(sql`
        update files set expires_at = null
        where id in (select value from json_each(${JSON.stringify(heldIds)}))
          and exists (
            select 1 from project_items as added_item
            where added_item.file_id = files.id
              or added_item.spec_file_id = files.id
          )
      `),
    ])

    const [added] = await db
      .select({ id: projectItems.id })
      .from(projectItems)
      .where(eq(projectItems.fileId, held.file.id))
      .limit(1)

    if (!added) {
      throw createError({
        message: 'The project has changed',
        status: 409,
        why: 'Somebody changed the project or this item just now, or the '
          + `project has ${PROJECT_ITEMS_LIMIT} artifacts and documents.`,
        fix: 'Reload the page and try again.',
      })
    }
  } finally {
    await deleteUnusedHeldFiles(db, {
      projectId: internalProjectId,
      fileIds: [
        ...heldIds,
        ...toFileIds([current?.fileId, current?.specFileId]),
      ],
      logger,
    })
  }

  return await listProjectItems(db, userId, project.id)
}

/** For good: the project has no older version. The original stays. */
export async function deleteProjectItem(
  db: DbClient,
  userId: number,
  itemId: string,
  logger: LoggerLike,
): Promise<ProjectItemList> {
  const internalId = decodeProjectItemId(itemId)
  const [item] = internalId === null
    ? []
    : await db
      .select({ projectId: projectItems.projectId })
      .from(projectItems)
      .where(eq(projectItems.id, internalId))
      .limit(1)

  if (!item || internalId === null) {
    throw createProjectItemNotFoundError()
  }

  const project = await requireOpenProject(db, userId, item.projectId, 'edit')
  const { artifactStorage } = schema
  const [deleted] = await db.batch([
    db.delete(projectItems)
      .where(and(
        eq(projectItems.id, internalId),
        eq(projectItems.projectId, project.id),
        sql`exists (
          select 1 from ${projects}
          where ${projects.id} = ${projectItems.projectId}
            and ${isOpenProject(projects, userId, 'edit')}
        )`,
      ))
      .returning({
        fileId: projectItems.fileId,
        specFileId: projectItems.specFileId,
      }),
    db.delete(artifactStorage).where(and(
      eq(artifactStorage.artifactId, toItemStorageId(internalId)),
      sql`not exists (
        select 1 from ${projectItems} where ${projectItems.id} = ${internalId}
      )`,
    )),
  ])

  if (deleted.length === 0) {
    throw createProjectItemNotFoundError()
  }

  await deleteUnusedHeldFiles(db, {
    projectId: decodePublicId(project.id),
    fileIds: deleted.flatMap((row) => {
      return toFileIds([row.fileId, row.specFileId])
    }),
    logger,
  })

  return await listProjectItems(db, userId, project.id)
}
