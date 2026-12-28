import type { AnyColumn, SQL } from 'drizzle-orm'
import type { ProjectRole } from '#shared/utils/project-sharing'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { and, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { hasProjectRole } from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'
import { decodeKnowledgeProjectId } from '~~/server/utils/knowledge/linked-files'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * Who can open a project (BES-818). A project belongs to one person, and an
 * organization's project can be shared with chosen people or with every
 * member. This file is the only place that reads the sharing. A query that is
 * for the owner alone, such as skills, keeps the check of `projects.user_id`
 * with `isInReachableSpace`. See "Shared projects" in
 * `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

interface ProjectTable {
  id: AnyColumn
  userId: AnyColumn
  organizationId: AnyColumn
  audience: AnyColumn
  everyoneRole: AnyColumn
}

/** A person: their number, or a column of the statement that holds it. */
type PersonRef = number | AnyColumn

const SHARING_RULE_PATH = '$."project-sharing"'

function isChosenPerson(
  table: ProjectTable,
  userId: PersonRef,
  needed: 'use' | 'edit',
): SQL {
  const { projectMembers } = schema

  return sql`exists (
    select 1 from ${projectMembers}
    where ${projectMembers.projectId} = ${table.id}
      and ${projectMembers.userId} = ${userId}
      ${needed === 'edit' ? sql`and ${projectMembers.role} = 'edit'` : sql``}
  )`
}

/**
 * The person has a share of the project. Without the membership in the
 * organization and its switch this opens nothing, see `isSharedProject`.
 */
function hasShare(
  table: ProjectTable,
  userId: PersonRef,
  needed: 'use' | 'edit',
): SQL {
  const forEveryone = needed === 'edit'
    ? sql`${table.audience} = 'organization' and ${table.everyoneRole} = 'edit'`
    : sql`${table.audience} = 'organization'`

  return sql`((${forEveryone}) or ${isChosenPerson(table, userId, needed)})`
}

/**
 * The person is a member of the organization now, and neither the
 * organization nor the site admin turned sharing off. Shared chats ask it
 * too, see `server/utils/space-shares/access.ts`.
 */
export function isMemberWithSharing(
  organizationId: AnyColumn,
  userId: PersonRef,
): SQL {
  const { organizationMembers, organizations } = schema

  return sql`exists (
    select 1 from ${organizationMembers}
    inner join ${organizations}
      on ${organizations.id} = ${organizationMembers.organizationId}
      and ${organizations.suspendedAt} is null
      and coalesce(
        json_extract(${organizations.featureRules}, ${SHARING_RULE_PATH}),
        'on'
      ) <> 'off'
      and coalesce(
        json_extract(${organizations.siteFeatureRules}, ${SHARING_RULE_PATH}),
        'on'
      ) <> 'off'
    where ${organizationMembers.organizationId} = ${organizationId}
      and ${organizationMembers.userId} = ${userId}
  )`
}

/** Shared with this person, and sharing is on. */
function isSharedProject(
  table: ProjectTable,
  userId: PersonRef,
  needed: 'use' | 'edit',
): SQL {
  return sql`(
    ${table.audience} is not null
    and ${isMemberWithSharing(table.organizationId, userId)}
    and ${hasShare(table, userId, needed)}
  )`
}

function isOwnProject(table: ProjectTable, userId: PersonRef): SQL {
  return sql`(${table.userId} = ${userId} and ${isInReachableSpace(table)})`
}

/**
 * The person can open this project with at least this role. It works as `RAW`
 * of a relational query and as the condition of a join too. A chat that shows
 * the name of its project joins with it, because a person can lose a project
 * and keep the chat. `userId` can be a column of another table of the
 * statement, for a job that works for many people.
 */
export function isOpenProject(
  table: ProjectTable,
  userId: PersonRef,
  needed: ProjectRole = 'use',
): SQL {
  return needed === 'owner'
    ? isOwnProject(table, userId)
    : sql`(${isOwnProject(table, userId)}
      or ${isSharedProject(table, userId, needed)})`
}

/** `isOpenProject` for lists and for a project that a chat goes into. */
export function isOpenProjectInSpace(
  table: ProjectTable,
  userId: number,
  spaceId: SpaceId,
): SQL {
  return spaceId === null
    ? sql`(${table.organizationId} is null
      and ${isOpenProject(table, userId)})`
    : sql`(${table.organizationId} = ${spaceId}
      and ${isOpenProject(table, userId)})`
}

/** The role of a person who can open the project. */
export function projectRoleOf(
  table: ProjectTable,
  userId: number,
): SQL<ProjectRole> {
  return sql<ProjectRole>`case
    when ${table.userId} = ${userId} then 'owner'
    when ${hasShare(table, userId, 'edit')} then 'edit'
    else 'use'
  end`
}

/** The project that a chat of this person shows, if they can still open it. */
export function joinsOpenProject(userId: number): SQL | undefined {
  return and(
    eq(schema.projects.id, schema.chats.projectId),
    isOpenProject(schema.projects, userId),
  )
}

/**
 * A file that a project holds for its organization (BES-823), for a person who
 * can open the project now. Nobody else reaches it, not even its last owner.
 */
export function isHeldFileOpenTo(
  table: { heldByProjectId: AnyColumn },
  userId: number,
): SQL {
  const { projects } = schema

  return sql`exists (
    select 1 from ${projects}
    where ${projects.id} = ${table.heldByProjectId}
      and ${isOpenProject(projects, userId)}
  )`
}

/**
 * The id of the project next to other columns of a chat. `db.batch` on D1
 * reads a row by the names of its columns, so two columns named `id` become
 * one and the values move.
 */
export const openProjectId = schema.projects.id.as('open_project_id')

export type OpenProject = typeof schema.projects.$inferSelect & {
  role: ProjectRole
}

export function createProjectNotFoundError() {
  return createError({
    message: 'Project not found',
    status: 404,
  })
}

/** Null when the project does not exist or the person cannot open it. */
export async function findOpenProject(
  db: Pick<DbClient, 'select'>,
  userId: number,
  projectId: string,
): Promise<OpenProject | null> {
  if (decodeKnowledgeProjectId(projectId) === null) {
    return null
  }

  const [row] = await db
    .select({
      project: schema.projects,
      role: projectRoleOf(schema.projects, userId),
    })
    .from(schema.projects)
    .where(and(
      eq(schema.projects.id, projectId),
      isOpenProject(schema.projects, userId),
    ))
    .limit(1)

  return row ? { ...row.project, role: row.role } : null
}

/**
 * The project of a chat, or null when the person cannot open it any more. A
 * chat then works as one outside a project, whatever its row still says.
 */
export async function toOpenProjectId(
  db: Pick<DbClient, 'select'>,
  userId: number,
  projectId: string | null,
): Promise<string | null> {
  if (projectId === null) {
    return null
  }

  const [project] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(
      eq(schema.projects.id, projectId),
      isOpenProject(schema.projects, userId),
    ))
    .limit(1)

  return project?.id ?? null
}

/**
 * A project that the person cannot open is the same 404 as one that does not
 * exist. Somebody who can open it, but not change it, is told so.
 */
export async function requireOpenProject(
  db: Pick<DbClient, 'select'>,
  userId: number,
  projectId: string,
  needed: ProjectRole = 'use',
): Promise<OpenProject> {
  const project = await findOpenProject(db, userId, projectId)

  if (!project) {
    throw createProjectNotFoundError()
  }

  if (!hasProjectRole(project.role, needed)) {
    throw createError({
      message: needed === 'owner'
        ? 'Only the owner of the project can do this'
        : 'You can use this project, but not change it',
      status: 403,
      why: 'The project is shared with you.',
      fix: 'Ask the owner of the project.',
    })
  }

  return project
}
