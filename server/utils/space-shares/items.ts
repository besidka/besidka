import type {
  SpaceItemProject,
  SpaceItemSharing,
} from '#shared/types/space-sharing.d'
import type {
  SpaceItemKind,
  SpaceShareAudience,
} from '#shared/utils/space-sharing'
import type { SQL } from 'drizzle-orm'
import type { SpaceShareRow } from '~~/server/utils/space-shares/access'
import type { SourceItem } from '~~/server/utils/space-shares/source-item'
import { and, asc, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { ulid } from 'ulid'
import { hasProjectRole } from '#shared/utils/project-sharing'
import { widensSpaceShare } from '#shared/utils/space-sharing'
import * as schema from '~~/server/db/schema'
import {
  createGoogleDataShareOptInError,
} from '~~/server/utils/google/data-guard'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  isOpenProject,
  isOpenProjectInSpace,
  projectRoleOf,
} from '~~/server/utils/projects/access'
import { isSharedByPerson } from '~~/server/utils/space-shares/access'
import {
  assertPersonAdded,
  assertSharingAllowed,
  insertPerson,
  isOwnShare,
  listSharePeople,
  removeSharePerson,
  requireNewPerson,
} from '~~/server/utils/space-shares/people'
import { encodeProjectItemId } from '~~/server/utils/space-shares/project-item-id'
import {
  isMadeFrom,
  loadSourceItem,
} from '~~/server/utils/space-shares/source-item'

/**
 * How the author shows an artifact or a document to colleagues (BES-826).
 * Readers get one version until the author presses "Update". Only the author
 * gets here: owners and admins cannot see, change or stop a share. See
 * "Shared documents and artifacts" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

export interface SpaceItemRef {
  kind: SpaceItemKind
  id: string
}

export interface SpaceItemShareChange {
  audience: SpaceShareAudience
  /** For the audience `project`. */
  projectId?: string
  /** Adds one member to the chosen people. */
  email?: string
  /** The author confirmed the Google data. */
  includeGoogleContent?: boolean
}

type ItemShare = SpaceShareRow & { isOpen: boolean }

const PROJECTS_LIMIT = 200
const { chats, projectItems, projects, spaceShares } = schema

function isShareOf(source: SourceItem) {
  return source.kind === 'artifact'
    ? eq(spaceShares.artifactId, source.artifactId)
    : eq(spaceShares.documentRootId, source.rootId)
}

function sharedVersionOf(source: SourceItem) {
  return {
    title: source.title,
    version: source.version,
    ...(source.kind === 'document' ? { documentId: source.documentId } : {}),
    sharedAt: new Date(),
    snapshotId: ulid(),
    googleOptInAt: source.googleDerivedAt ? new Date() : sql`NULL`,
  }
}

function hasNewerVersion(share: SpaceShareRow, source: SourceItem): boolean {
  return share.title !== source.title
    || share.version !== source.version
    || (source.kind === 'document' && share.documentId !== source.documentId)
}

async function listItemProjects(
  db: DbClient,
  userId: number,
  organizationId: number,
): Promise<SpaceItemProject[]> {
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      audience: projects.audience,
      filesGivenAt: projects.filesGivenAt,
      role: projectRoleOf(projects, userId).as('role'),
    })
    .from(projects)
    .where(isOpenProjectInSpace(projects, userId, organizationId))
    .orderBy(asc(sql`${projects.name} collate nocase`), asc(projects.id))
    .limit(PROJECTS_LIMIT)

  return rows.map((row) => {
    const isShared = row.audience !== null

    return {
      id: row.id,
      name: row.name,
      isShared,
      canAdd: isShared
        && row.filesGivenAt !== null
        && hasProjectRole(row.role, 'edit'),
    }
  })
}

async function findOriginProjectId(
  db: DbClient,
  userId: number,
  source: SourceItem,
): Promise<string | null> {
  if (source.originChatId === null) {
    return null
  }

  const [chat] = await db
    .select({ projectId: chats.projectId })
    .from(chats)
    .where(and(eq(chats.id, source.originChatId), eq(chats.userId, userId)))
    .limit(1)

  return chat?.projectId ?? null
}

async function listAddedItems(
  db: DbClient,
  userId: number,
  source: SourceItem,
) {
  const rows = await db
    .select({ projectId: projectItems.projectId, id: projectItems.id })
    .from(projectItems)
    .where(and(
      eq(projectItems.organizationId, source.organizationId),
      isMadeFrom(source, userId),
    ))
    .orderBy(asc(projectItems.id))
    .limit(PROJECTS_LIMIT)

  return rows.map(({ projectId, id }) => {
    return { projectId, itemId: encodeProjectItemId(id) }
  })
}

/** A share with a project that the author lost does not count any more. */
async function findItemShare(
  db: DbClient,
  userId: number,
  source: SourceItem,
  openProjects: SpaceItemProject[],
): Promise<ItemShare | null> {
  const [row] = await db
    .select({
      share: spaceShares,
      isOpen: sql<number>`${isSharedByPerson(spaceShares, userId)}`
        .mapWith(Number)
        .as('is_open'),
    })
    .from(spaceShares)
    .where(and(isShareOf(source), eq(spaceShares.userId, userId)))
    .limit(1)

  if (
    !row
    || row.share.snapshotId === null
    || (row.share.audience === 'project'
      && !openProjects.some(({ id }) => id === row.share.projectId))
  ) {
    return null
  }

  return { ...row.share, isOpen: row.isOpen === 1 }
}

async function describeItemSharing(
  db: DbClient,
  userId: number,
  source: SourceItem,
): Promise<SpaceItemSharing> {
  const [
    policy, itemProjects, originProjectId, addedItems,
  ] = await Promise.all([
    loadOrganizationPolicy(db, source.organizationId),
    listItemProjects(db, userId, source.organizationId),
    findOriginProjectId(db, userId, source),
    listAddedItems(db, userId, source),
  ])
  const share = await findItemShare(db, userId, source, itemProjects)

  return {
    kind: source.kind,
    title: source.title,
    organizationName: policy?.organizationName ?? '',
    isOff: isFeatureGroupOff(policy, 'project-sharing'),
    holdsGoogleData: source.googleDerivedAt !== null,
    version: source.version,
    projects: itemProjects,
    suggestedProjectId: itemProjects
      .find(({ id }) => id === originProjectId)?.id ?? null,
    addedItems: addedItems.filter(({ projectId }) => {
      return itemProjects.some(({ id }) => id === projectId)
    }),
    share: share
      ? {
        slug: share.slug,
        audience: share.audience,
        projectId: share.projectId,
        sharedAt: (share.sharedAt ?? share.createdAt).toISOString(),
        version: share.version ?? source.version,
        hasChanges: hasNewerVersion(share, source),
        isOpen: share.isOpen,
        holdsGoogleData: share.googleOptInAt !== null,
        people: await listSharePeople(db, share),
      }
      : null,
  }
}

export async function loadItemSharing(
  db: DbClient,
  userId: number,
  item: SpaceItemRef,
): Promise<SpaceItemSharing> {
  return await describeItemSharing(
    db,
    userId,
    await loadSourceItem(db, userId, item.kind, item.id),
  )
}

function toShareProjectId(
  openProjects: SpaceItemProject[],
  change: SpaceItemShareChange,
): string | null {
  if (change.audience !== 'project') {
    return null
  }

  const project = openProjects.find(({ id }) => id === change.projectId)

  if (!project) {
    throw createError({
      message: 'Choose a project of the organization that you can open',
      status: 409,
      fix: 'Choose another project, or share it with chosen people.',
    })
  }

  return project.id
}

/** The author may have lost the project since it was read. */
function isProjectStillOpen(userId: number, projectId: string): SQL {
  return sql`exists (select 1 from ${projects}
    where ${eq(projects.id, projectId)}
      and ${isOpenProject(projects, userId)})`
}

/** The row waits without a version, so nobody can open it yet. */
async function prepareItemShare(
  db: DbClient,
  userId: number,
  source: SourceItem,
): Promise<string> {
  await db.delete(spaceShares).where(and(
    isShareOf(source),
    eq(spaceShares.userId, userId),
    sql`(${spaceShares.snapshotId} is null
      or ${spaceShares.audience} = 'project')`,
  ))

  const [created] = await db.insert(spaceShares)
    .values({
      organizationId: source.organizationId,
      userId,
      kind: source.kind,
      audience: 'people',
      ...(source.kind === 'artifact'
        ? { artifactId: source.artifactId }
        : { documentRootId: source.rootId, documentId: source.documentId }),
    })
    .onConflictDoNothing()
    .returning({ id: spaceShares.id })

  if (!created) {
    throw createError({
      message: `This ${source.kind} was shared from another tab just now`,
      status: 409,
      fix: 'Close this window and open it again.',
    })
  }

  return created.id
}

/**
 * Shares the newest version, or changes who can open the shared one. A change
 * of the audience never shows another version, only "Update" does.
 */
export async function shareItem(
  db: DbClient,
  userId: number,
  item: SpaceItemRef,
  change: SpaceItemShareChange,
): Promise<SpaceItemSharing> {
  const source = await loadSourceItem(db, userId, item.kind, item.id)

  await assertSharingAllowed(db, source.organizationId)

  const openProjects = await listItemProjects(
    db,
    userId,
    source.organizationId,
  )
  const share = await findItemShare(db, userId, source, openProjects)
  const projectId = toShareProjectId(openProjects, change)
  const holdsGoogleData = share
    ? share.googleOptInAt !== null
    : source.googleDerivedAt !== null
  const isOtherProject = share?.audience === 'project'
    && share.projectId !== projectId
  const isWider = isOtherProject
    || widensSpaceShare(share, { ...change, showFiles: false })

  if (holdsGoogleData && isWider && change.includeGoogleContent !== true) {
    throw createGoogleDataShareOptInError('colleagues', source.kind)
  }

  const person = change.email
    ? await requireNewPerson(db, userId, source, change.email)
    : null
  const shareId = share?.id ?? await prepareItemShare(db, userId, source)

  const [changed] = await db.batch([
    db.update(spaceShares)
      .set({
        audience: change.audience,
        projectId: projectId ?? sql`NULL`,
        ...(share ? {} : sharedVersionOf(source)),
      })
      .where(and(
        isOwnShare(shareId, userId),
        projectId === null ? undefined : isProjectStillOpen(userId, projectId),
      ))
      .returning({ id: spaceShares.id }),
    ...(person ? [insertPerson(db, shareId, userId, person.id)] : []),
  ])

  if (changed.length === 0) {
    throw createError({
      message: `The ${source.kind} was not shared`,
      status: 409,
      why: 'You cannot open the project any more, or you left just now.',
      fix: 'Reload the page and try again.',
    })
  }

  if (person) {
    await assertPersonAdded(db, shareId, person.id)
  }

  return await describeItemSharing(db, userId, source)
}

/** Shows the readers the newest version. */
export async function updateItemShare(
  db: DbClient,
  userId: number,
  item: SpaceItemRef,
  input: { includeGoogleContent?: boolean },
): Promise<SpaceItemSharing> {
  const source = await loadSourceItem(db, userId, item.kind, item.id)
  const share = await findItemShare(
    db,
    userId,
    source,
    await listItemProjects(db, userId, source.organizationId),
  )

  if (!share) {
    throw createError({
      message: `This ${source.kind} is not shared any more`,
      status: 409,
      fix: 'Share it again.',
    })
  }

  await assertSharingAllowed(db, source.organizationId)

  if (source.googleDerivedAt && input.includeGoogleContent !== true) {
    throw createGoogleDataShareOptInError('colleagues', source.kind)
  }

  await db.update(spaceShares)
    .set(sharedVersionOf(source))
    .where(isOwnShare(share.id, userId))

  return await describeItemSharing(db, userId, source)
}

export async function removeItemSharePerson(
  db: DbClient,
  userId: number,
  item: SpaceItemRef,
  personId: string,
): Promise<SpaceItemSharing> {
  const source = await loadSourceItem(db, userId, item.kind, item.id)
  const share = await findItemShare(
    db,
    userId,
    source,
    await listItemProjects(db, userId, source.organizationId),
  )

  await removeSharePerson(db, { kind: source.kind, share }, personId)

  return await describeItemSharing(db, userId, source)
}

/** Works also while sharing is off: closing is always allowed. */
export async function stopItemShare(
  db: DbClient,
  userId: number,
  item: SpaceItemRef,
): Promise<SpaceItemSharing> {
  const source = await loadSourceItem(db, userId, item.kind, item.id)

  await db.delete(spaceShares).where(and(
    isShareOf(source),
    eq(spaceShares.userId, userId),
  ))

  return await describeItemSharing(db, userId, source)
}
