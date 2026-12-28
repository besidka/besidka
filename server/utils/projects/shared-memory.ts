import type { SQL } from 'drizzle-orm'
import type {
  SharedMemoryEntry,
  SharedMemoryPayload,
} from '#shared/types/project-shared-memory.d'
import type { SharedMemoryInput } from '#shared/utils/project-shared-memory'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { MemoryJevChecker } from '~~/server/utils/memory/jev-check'
import type { OpenProject } from '~~/server/utils/projects/access'
import { and, asc, eq, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import { createError } from 'evlog'
import { hasProjectRole } from '#shared/utils/project-sharing'
import {
  countSharedMemoryChars,
  SHARED_MEMORY_LIMITS,
} from '#shared/utils/project-shared-memory'
import * as schema from '~~/server/db/schema'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import {
  decodeKnowledgeProjectId,
} from '~~/server/utils/knowledge/linked-files'
import { evaluateMemoryEntry } from '~~/server/utils/memory/compliance'
import { assertEntryAllowed } from '~~/server/utils/memory/entries'
import { assertMemoryJevAllowed } from '~~/server/utils/memory/jev-check'
import {
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  createProjectNotFoundError,
  isOpenProject,
  requireOpenProject,
} from '~~/server/utils/projects/access'
import { assertMemoryAllowed } from '~~/server/utils/spaces/memory'

/**
 * The shared memory of a project (BES-824): short texts that people with
 * "Can edit" add by hand, for everybody who can open the project. Only the
 * routes in `server/api/v1/projects/[id]/shared-memory/` write it. No job, no
 * tool of a model and no MCP server may import this file, and
 * `tests/unit/server/utils/projects/shared-memory-writers.spec.ts` checks it.
 * The private notes of a person are in `memory_entries`.
 */

type DbClient = ReturnType<typeof useDb>

export interface SharedMemoryWriteContext {
  db: DbClient
  userId: number
  jev?: MemoryJevChecker | null
  logger: LoggerLike
}

type OrganizationProject = OpenProject & { organizationId: number }

const COMPLIANCE_ORIGIN = 'shared-memory'

function createEntryNotFoundError() {
  return createError({ message: 'Memory entry not found', status: 404 })
}

function createFullError() {
  const { maxEntries, maxTotalChars } = SHARED_MEMORY_LIMITS

  return createError({
    message: 'The memory of this project is full',
    status: 409,
    why: `It holds up to ${maxEntries} entries and `
      + `${maxTotalChars.toLocaleString('en-US')} characters in all.`,
    fix: 'Delete or shorten an entry first.',
  })
}

/** A project of one person has no shared memory, like one that is not there. */
async function requireOrganizationProject(
  db: DbClient,
  userId: number,
  projectId: string,
  needed: 'use' | 'edit' = 'use',
): Promise<OrganizationProject> {
  const project = await requireOpenProject(db, userId, projectId, needed)
  const { organizationId } = project

  if (organizationId === null) {
    throw createProjectNotFoundError()
  }

  return { ...project, organizationId }
}

function isEntryOf(projectId: string): SQL {
  return eq(schema.projectMemoryEntries.projectId, projectId)
}

function isStillOpen(
  projectId: string,
  userId: number,
  needed: 'use' | 'edit',
): SQL {
  const { projects } = schema

  return sql`exists (select 1 from ${projects}
    where ${eq(projects.id, projectId)}
      and ${isOpenProject(projects, userId, needed)})`
}

/** Characters of all entries of the project, but not of this one. */
function usedCharsSql(projectId: number, exceptId = 0): SQL {
  return sql`(
    select coalesce(sum(length(used.title) + length(used.body)), 0)
    from project_memory_entries as used
    where used.project_id = ${projectId} and used.id <> ${exceptId}
  )`
}

export async function loadSharedMemory(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<SharedMemoryPayload> {
  const { projectMemoryEntries } = schema
  const project = await requireOrganizationProject(db, userId, projectId)
  const author = alias(schema.users, 'author')
  const editor = alias(schema.users, 'editor')
  const rows = await db
    .select({
      id: projectMemoryEntries.id,
      title: projectMemoryEntries.title,
      body: projectMemoryEntries.body,
      addedBy: projectMemoryEntries.addedBy,
      createdAt: projectMemoryEntries.createdAt,
      updatedBy: projectMemoryEntries.updatedBy,
      updatedAt: projectMemoryEntries.updatedAt,
      addedByName: sql<string | null>`${author.name}`.as('added_by_name'),
      editedByName: sql<string | null>`${editor.name}`.as('edited_by_name'),
    })
    .from(projectMemoryEntries)
    .leftJoin(author, eq(author.id, projectMemoryEntries.addedBy))
    .leftJoin(editor, eq(editor.id, projectMemoryEntries.updatedBy))
    .where(isEntryOf(project.id))
    .orderBy(asc(projectMemoryEntries.id))
  const canEdit = hasProjectRole(project.role, 'edit')
  const isShared = project.audience !== null
  const entries = rows.map((row): SharedMemoryEntry => {
    const isEdited = row.updatedBy !== row.addedBy
      || row.updatedAt.getTime() > row.createdAt.getTime()

    return {
      id: row.id,
      title: row.title,
      body: row.body,
      addedByName: row.addedByName,
      addedAt: row.createdAt.toISOString(),
      isAddedByYou: row.addedBy === userId,
      editedAt: isEdited ? row.updatedAt.toISOString() : null,
      editedByName: isEdited ? row.editedByName : null,
      canDelete: canEdit || row.addedBy === userId,
    }
  })

  return {
    entries,
    canAdd: canEdit && isShared,
    canEdit,
    isShared,
    isOff: isFeatureGroupOff(
      await loadOrganizationPolicy(db, project.organizationId),
      'memory',
    ),
    usedChars: rows.reduce((sum, row) => {
      return sum + countSharedMemoryChars(row)
    }, 0),
  }
}

/** The same rules as for private memory, on the text that is saved. */
async function assertTextAllowed(
  context: SharedMemoryWriteContext,
  input: SharedMemoryInput,
): Promise<void> {
  const candidate = { ...input, description: '' }

  assertEntryAllowed({
    verdict: evaluateMemoryEntry({ ...candidate, sensitivity: 'none' }),
    complianceOrigin: COMPLIANCE_ORIGIN,
  }, context.logger)
  await assertMemoryJevAllowed(context.jev, candidate)
}

/**
 * A chat that used Gmail or Google Drive keeps that content to its owner, see
 * `docs/google-data-provenance.md`. The page does not offer to add from such
 * a chat, and this is the check behind it.
 */
async function assertChatCanBeShared(
  context: SharedMemoryWriteContext,
  chatId: string,
): Promise<void> {
  const chat = await context.db.query.chats.findFirst({
    where: { id: chatId, userId: context.userId },
    columns: { googleDataAt: true },
  })

  if (!chat) {
    throw createError({ message: 'Chat not found', status: 404 })
  }

  if (chat.googleDataAt) {
    throw createError({
      message: 'Text from this chat cannot be added',
      status: 403,
      why: 'The chat used your Google data, which stays with you.',
    })
  }
}

/** All entries are added, or none. */
export async function addSharedMemoryEntries(
  context: SharedMemoryWriteContext,
  projectId: string,
  inputs: SharedMemoryInput[],
  sourceChatId?: string,
): Promise<void> {
  const { db, userId } = context
  const { projects } = schema
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'edit',
  )

  if (project.audience === null) {
    throw createError({
      message: 'Share the project first',
      status: 409,
      why: 'Only a shared project has a memory for everybody in it.',
    })
  }

  await assertMemoryAllowed(db, project.organizationId)

  if (sourceChatId !== undefined) {
    await assertChatCanBeShared(context, sourceChatId)
  }

  for (const input of inputs) {
    await assertTextAllowed(context, input)
  }

  const internalId = decodeKnowledgeProjectId(project.id) ?? 0
  const now = Math.floor(Date.now() / 1000)
  const addedChars = inputs.reduce((sum, input) => {
    return sum + countSharedMemoryChars(input)
  }, 0)
  const added = await db.all<{ id: number }>(sql`
    insert into project_memory_entries (
      created_at, updated_at, project_id, organization_id, title, body,
      added_by, updated_by
    )
    select ${now}, ${now}, ${projects.id}, ${projects.organizationId},
      json_extract(entry.value, '$.title'), json_extract(entry.value, '$.body'),
      ${userId}, ${userId}
    from ${projects}, json_each(${JSON.stringify(inputs)}) as entry
    where ${projects.id} = ${internalId}
      and ${projects.audience} is not null
      and ${isOpenProject(projects, userId, 'edit')}
      and (
        select count(*) from project_memory_entries as counted
        where counted.project_id = ${internalId}
      ) + ${inputs.length} <= ${SHARED_MEMORY_LIMITS.maxEntries}
      and ${usedCharsSql(internalId)} + ${addedChars}
        <= ${SHARED_MEMORY_LIMITS.maxTotalChars}
    order by entry.key
    returning id
  `)

  if (added.length === 0) {
    await requireOrganizationProject(db, userId, projectId, 'edit')

    throw createFullError()
  }

  context.logger.set({
    attributes: {
      sharedMemory: {
        entryIds: added.map(entry => encodePublicId(Number(entry.id))),
        fromChat: sourceChatId !== undefined,
      },
    },
  })
}

export async function updateSharedMemoryEntry(
  context: SharedMemoryWriteContext,
  projectId: string,
  entryId: string,
  input: SharedMemoryInput,
): Promise<void> {
  const { db, userId } = context
  const { projectMemoryEntries } = schema
  const project = await requireOrganizationProject(
    db,
    userId,
    projectId,
    'edit',
  )
  const internalEntryId = decodeKnowledgeProjectId(entryId)

  if (internalEntryId === null) {
    throw createEntryNotFoundError()
  }

  await assertMemoryAllowed(db, project.organizationId)
  await assertTextAllowed(context, input)

  const isThisEntry = and(
    eq(projectMemoryEntries.id, entryId),
    isEntryOf(project.id),
  )
  const internalId = decodeKnowledgeProjectId(project.id) ?? 0
  const changed = await db.update(projectMemoryEntries)
    .set({ ...input, updatedBy: userId, updatedAt: new Date() })
    .where(and(
      isThisEntry,
      isStillOpen(project.id, userId, 'edit'),
      sql`${usedCharsSql(internalId, internalEntryId)}
        + ${countSharedMemoryChars(input)}
        <= ${SHARED_MEMORY_LIMITS.maxTotalChars}`,
    ))
    .returning({ id: projectMemoryEntries.id })

  if (changed.length > 0) {
    return
  }

  const [stored] = await db
    .select({ id: projectMemoryEntries.id })
    .from(projectMemoryEntries)
    .where(isThisEntry)
    .limit(1)

  throw stored ? createFullError() : createEntryNotFoundError()
}

/** People with "Can edit" delete every entry, and others their own. */
export async function deleteSharedMemoryEntry(
  db: DbClient,
  userId: number,
  projectId: string,
  entryId: string,
): Promise<void> {
  const { projectMemoryEntries } = schema
  const project = await requireOrganizationProject(db, userId, projectId)

  if (decodeKnowledgeProjectId(entryId) === null) {
    throw createEntryNotFoundError()
  }

  const canEdit = hasProjectRole(project.role, 'edit')
  const deleted = await db.delete(projectMemoryEntries)
    .where(and(
      eq(projectMemoryEntries.id, entryId),
      isEntryOf(project.id),
      canEdit ? undefined : eq(projectMemoryEntries.addedBy, userId),
      isStillOpen(project.id, userId, canEdit ? 'edit' : 'use'),
    ))
    .returning({ id: projectMemoryEntries.id })

  if (deleted.length > 0) {
    return
  }

  const [stored] = await db
    .select({ id: projectMemoryEntries.id })
    .from(projectMemoryEntries)
    .where(and(eq(projectMemoryEntries.id, entryId), isEntryOf(project.id)))
    .limit(1)

  throw stored
    ? createError({
      message: 'You can delete only what you added',
      status: 403,
      why: 'You can use this project, but not change it.',
      fix: 'Ask a person who can edit the project.',
    })
    : createEntryNotFoundError()
}
