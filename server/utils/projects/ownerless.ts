import type { SQL } from 'drizzle-orm'
import type { OwnerlessProject } from '#shared/types/project-sharing.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { PROJECT_PEOPLE_LIMIT } from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'
import {
  createProjectNotFoundError,
  isOpenProject,
} from '~~/server/utils/projects/access'
import { moveFilesToOwner } from '~~/server/utils/projects/files'
import { deleteProjectRow } from '~~/server/utils/projects/lifecycle'
import {
  buildOwnerChange,
  deleteOwnerFromPeople,
} from '~~/server/utils/projects/sharing'

/**
 * A shared project stays when its owner leaves the organization or deletes
 * the account (BES-818). An owner of the organization names the next owner
 * without opening the project, or deletes it.
 */

type DbClient = ReturnType<typeof useDb>

const { organizationMembers, projectMembers, projects, users } = schema

const PROJECTS_LIMIT = 50

function isMember(organizationId: SQL, userId: SQL): SQL {
  return sql`exists (
    select 1 from ${organizationMembers}
    where ${organizationMembers.organizationId} = ${organizationId}
      and ${organizationMembers.userId} = ${userId}
  )`
}

/** Shared, and the person who owns it is not a member any more. */
function isOwnerless(organizationId: number): SQL | undefined {
  return and(
    eq(projects.organizationId, organizationId),
    isNotNull(projects.audience),
    sql`not ${isMember(
      sql`${projects.organizationId}`,
      sql`${projects.userId}`,
    )}`,
  )
}

async function listCandidates(
  db: DbClient,
  organizationId: number,
  project: { id: string, audience: 'people' | 'organization' | null },
) {
  const isCandidate = and(
    eq(organizationMembers.organizationId, organizationId),
    project.audience === 'organization'
      ? undefined
      : sql`exists (
        select 1 from ${projectMembers}
        where ${eq(projectMembers.projectId, project.id)}
          and ${projectMembers.userId} = ${organizationMembers.userId}
      )`,
  )
  const rows = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(organizationMembers)
    .innerJoin(users, eq(users.id, organizationMembers.userId))
    .where(isCandidate)
    .orderBy(asc(sql`${users.name} collate nocase`), asc(users.id))
    .limit(PROJECT_PEOPLE_LIMIT)

  return rows.map(row => ({ ...row, userId: String(row.userId) }))
}

/**
 * The name of a project that was shared with chosen people is only for them,
 * so the owner of the organization sees who had it and who can take it.
 */
export async function listOwnerlessProjects(
  db: DbClient,
  organizationId: number,
  viewerId: number,
): Promise<OwnerlessProject[]> {
  const rows = await db
    .select({
      id: projects.id,
      name: projects.name,
      audience: projects.audience,
      formerOwnerName: users.name,
      isOpen: sql<number>`${isOpenProject(projects, viewerId)}`,
    })
    .from(projects)
    .innerJoin(users, eq(users.id, projects.userId))
    .where(isOwnerless(organizationId))
    .orderBy(asc(projects.createdAt), asc(projects.id))
    .limit(PROJECTS_LIMIT)
  const found: OwnerlessProject[] = []

  for (const { isOpen, audience, ...row } of rows) {
    found.push({
      ...row,
      name: isOpen ? row.name : null,
      audience: audience ?? 'people',
      candidates: await listCandidates(db, organizationId, {
        id: row.id,
        audience,
      }),
    })
  }

  return found
}

/** The next owner can open the project already, so nobody gains access. */
export async function nameProjectOwner(
  db: DbClient,
  organizationId: number,
  projectId: string,
  ownerId: number,
): Promise<void> {
  const [changed] = await db.batch([
    db.update(projects)
      .set(buildOwnerChange(ownerId))
      .where(and(
        eq(projects.id, projectId),
        isOwnerless(organizationId),
        isMember(sql`${projects.organizationId}`, sql`${ownerId}`),
        sql`(${projects.audience} = 'organization' or exists (
          select 1 from ${projectMembers}
          where ${projectMembers.projectId} = ${projects.id}
            and ${projectMembers.userId} = ${ownerId}
        ))`,
      ))
      .returning({ id: projects.id }),
    ...moveFilesToOwner(db, projectId, ownerId),
    ...deleteOwnerFromPeople(db, projectId, ownerId),
  ])

  if (changed.length > 0) {
    return
  }

  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), isOwnerless(organizationId)))
    .limit(1)

  throw project
    ? createError({
      message: 'This person cannot own the project',
      status: 409,
      why: 'The next owner is a member who can open the project already.',
      fix: 'Reload the page and choose somebody else.',
    })
    : createProjectNotFoundError()
}

export async function deleteOwnerlessProject(
  db: DbClient,
  organizationId: number,
  projectId: string,
  logger: LoggerLike,
): Promise<void> {
  const [project] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.id, projectId), isOwnerless(organizationId)))
    .limit(1)

  if (!project) {
    throw createProjectNotFoundError()
  }

  await deleteProjectRow(db, project.id, isOwnerless(organizationId), logger)
}

/**
 * The next owner of each project, see `handOverProjectsOfDeletedUser`. A
 * column at the top of a selected `sql` loses the name of its table, so the
 * caller puts this one inside another.
 */
function nextOwnerOf(): SQL {
  const isCurrentMember = isMember(
    sql`${projects.organizationId}`,
    sql`${projectMembers.userId}`,
  )

  return sql`coalesce(
    (select ${projectMembers.userId} from ${projectMembers}
      where ${projectMembers.projectId} = ${projects.id}
        and ${projectMembers.role} = 'edit'
        and ${isCurrentMember}
      order by ${projectMembers.id} limit 1),
    (select ${organizationMembers.userId} from ${organizationMembers}
      where ${projects.audience} = 'organization'
        and ${organizationMembers.organizationId}
          = ${projects.organizationId}
        and ${organizationMembers.role} = 'owner'
      order by ${organizationMembers.id} limit 1),
    (select ${projectMembers.userId} from ${projectMembers}
      where ${projectMembers.projectId} = ${projects.id}
        and ${isCurrentMember}
      order by ${projectMembers.id} limit 1)
  )`
}

/**
 * Before an account is deleted, its shared projects get an owner by
 * themselves, because the row of a project goes with the row of its user: the
 * person who can edit for the longest time, else an owner of the organization
 * when the project is for everybody, else the person who uses it for the
 * longest time. A project that nobody else can open is deleted with the
 * account. It runs after the memberships of the person are deleted.
 */
export async function handOverProjectsOfDeletedUser(
  db: DbClient,
  userId: number,
): Promise<number> {
  const owned = await db
    .select({
      id: projects.id,
      organizationId: projects.organizationId,
      nextOwnerId: sql<number | null>`${nextOwnerOf()}`,
    })
    .from(projects)
    .where(and(
      eq(projects.userId, userId),
      isNotNull(projects.organizationId),
      isNotNull(projects.audience),
    ))
  let handedOver = 0

  for (const project of owned) {
    if (project.organizationId === null || project.nextOwnerId === null) {
      continue
    }

    await nameProjectOwner(
      db,
      project.organizationId,
      project.id,
      project.nextOwnerId,
    )
    handedOver += 1
  }

  await forgetPersonInProjects(db, userId)

  return handedOver
}

/**
 * 0 is nobody. Null would mean that the owner wrote the instructions. A
 * project that still belongs to the person here goes with the account, and
 * its shared memory with it; no foreign key does that.
 */
async function forgetPersonInProjects(
  db: DbClient,
  userId: number,
): Promise<void> {
  const { projectMemoryEntries } = schema

  await db.batch([
    db.delete(projectMemoryEntries).where(sql`exists (
      select 1 from ${projects}
      where ${projects.id} = ${projectMemoryEntries.projectId}
        and ${projects.userId} = ${userId}
    )`),
    db.update(projectMemoryEntries)
      .set({ addedBy: 0 })
      .where(eq(projectMemoryEntries.addedBy, userId)),
    db.update(projectMemoryEntries)
      .set({ updatedBy: 0 })
      .where(eq(projectMemoryEntries.updatedBy, userId)),
    db.update(projects)
      .set({ instructionsUpdatedBy: 0 })
      .where(and(
        isNotNull(projects.organizationId),
        eq(projects.instructionsUpdatedBy, userId),
      )),
    db.update(projectMembers)
      .set({ addedBy: null })
      .where(eq(projectMembers.addedBy, userId)),
  ])
}
