import type { SQL } from 'drizzle-orm'
import { and, eq, isNotNull, isNull, notExists, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { decodeKnowledgeProjectId } from '~~/server/utils/knowledge/linked-files'

/**
 * What goes away with a share of a project (BES-818). The rows of
 * `project_members` and `project_states` have no foreign key, so everything
 * that ends an access calls one of these.
 */

type DbClient = ReturnType<typeof useDb>

const {
  chats,
  organizations,
  projectMembers,
  projects,
  projectStates,
  spaceShares,
} = schema

/**
 * The person of a row is neither the owner of the project nor somebody it is
 * shared with. The switch of the organization does not count: when sharing is
 * turned on again, everybody has their chats back in the project.
 */
function hasNoShare(projectId: number, userId: SQL): SQL {
  return sql`not exists (
    select 1 from ${projects}
    where ${projects.id} = ${projectId}
      and (
        ${projects.userId} = ${userId}
        or ${projects.audience} = 'organization'
        or (${projects.audience} = 'people' and exists (
          select 1 from ${projectMembers}
          where ${projectMembers.projectId} = ${projectId}
            and ${projectMembers.userId} = ${userId}
        ))
      )
  )`
}

/**
 * Runs in the same batch as a change of the sharing: the chats of a person
 * who lost the project stay with the person, outside the project. What the
 * person shared with the people of the project closes (BES-825).
 */
export function detachPeopleWithoutShare(db: DbClient, projectId: string) {
  const internalId = decodeKnowledgeProjectId(projectId) ?? 0

  return [
    db.delete(spaceShares).where(and(
      eq(spaceShares.projectId, projectId),
      hasNoShare(internalId, sql`${spaceShares.userId}`),
    )),
    db.update(chats)
      .set({ projectId: sql`NULL` })
      .where(and(
        eq(chats.projectId, projectId),
        isNotNull(chats.organizationId),
        hasNoShare(internalId, sql`${chats.userId}`),
      )),
    db.delete(projectStates).where(and(
      eq(projectStates.projectId, projectId),
      hasNoShare(internalId, sql`${projectStates.userId}`),
    )),
  ] as const
}

/** With `ownerId` only while that person still owns the project. */
export function deleteSharesOfProject(
  db: DbClient,
  projectId: string,
  ownerId?: number,
) {
  const isStillOwned = ownerId === undefined
    ? undefined
    : sql`exists (select 1 from ${projects}
      where ${eq(projects.id, projectId)} and ${projects.userId} = ${ownerId})`

  return [
    db.delete(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), isStillOwned)),
    db.delete(projectStates)
      .where(and(eq(projectStates.projectId, projectId), isStillOwned)),
  ] as const
}

/**
 * One person in one organization, or everything of either. It runs after a
 * person left, so a person who joins again starts without the old projects.
 */
export async function deleteSharesOf(
  db: DbClient,
  owner:
    | { organizationId: number, userId?: number }
    | { organizationId?: undefined, userId: number },
): Promise<void> {
  const filter = (table: typeof projectMembers | typeof projectStates) => and(
    owner.organizationId === undefined
      ? undefined
      : eq(table.organizationId, owner.organizationId),
    owner.userId === undefined ? undefined : eq(table.userId, owner.userId),
  )

  await db.batch([
    db.delete(projectMembers).where(filter(projectMembers)),
    db.delete(projectStates).where(filter(projectStates)),
  ])
}

/**
 * The shared memory of a deleted project (BES-824). It is not part of a
 * share: when the sharing stops, the entries stay in the project.
 */
export function deleteSharedMemoryOf(db: DbClient, projectId: string) {
  const { projectMemoryEntries } = schema

  return db.delete(projectMemoryEntries).where(and(
    eq(projectMemoryEntries.projectId, projectId),
    sql`not exists (
      select 1 from ${projects} where ${eq(projects.id, projectId)}
    )`,
  ))
}

/**
 * Rows whose organization is gone, and shared memory whose project is gone,
 * for the hourly sweep.
 */
export async function deleteOrphanedShares(db: DbClient): Promise<void> {
  const { projectMemoryEntries } = schema
  const orphans = (table: typeof projectMembers | typeof projectStates) => {
    return notExists(db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, table.organizationId)))
  }

  await db.batch([
    db.delete(projectMembers).where(orphans(projectMembers)),
    db.delete(projectStates).where(orphans(projectStates)),
    db.delete(projectMemoryEntries).where(notExists(db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, projectMemoryEntries.projectId)))),
  ])
}

/** A project that only its owner can open. */
export function isPrivateProject(): SQL {
  return isNull(projects.audience)
}
