import type { SQL } from 'drizzle-orm'
import type { ProjectMemoryStatus } from '#shared/types/projects.d'
import type { ProjectRole } from '#shared/utils/project-sharing'
import type { ProjectCursor } from '~~/server/utils/projects/cursor'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { containsLikeEscaped } from '~~/server/utils/db/like'
import {
  isOpenProjectInSpace,
  projectRoleOf,
} from '~~/server/utils/projects/access'

type DbClient = ReturnType<typeof useDb>

const { projectMembers, projects, projectStates } = schema

export interface ProjectListInput {
  sortBy: 'activity' | 'name'
  isArchived: boolean
  isPinned?: boolean
  search?: string
  cursor: ProjectCursor | null
  limit: number
}

function stateOf(
  column:
    | typeof projectStates.pinnedAt
    | typeof projectStates.activityAt
    | typeof projectStates.memoryStatus,
  userId: number,
): SQL {
  return sql`(
    select ${column} from ${projectStates}
    where ${projectStates.projectId} = ${projects.id}
      and ${projectStates.userId} = ${userId}
  )`
}

/**
 * When this person used the project last. For a project that somebody else
 * owns it is never the time of a colleague: a chat of theirs is private, and
 * the time would tell when they wrote.
 */
function activityOf(userId: number, spaceId: SpaceId): SQL {
  if (spaceId === null) {
    return sql`${projects.activityAt}`
  }

  return sql`(case
    when ${projects.userId} = ${userId} then ${projects.activityAt}
    else coalesce(
      ${stateOf(projectStates.activityAt, userId)},
      (
        select ${projectMembers.createdAt} from ${projectMembers}
        where ${projectMembers.projectId} = ${projects.id}
          and ${projectMembers.userId} = ${userId}
      ),
      ${projects.createdAt}
    )
  end)`
}

function pinOf(userId: number, spaceId: SpaceId): SQL {
  if (spaceId === null) {
    return sql`${projects.pinnedAt}`
  }

  return sql`(case
    when ${projects.userId} = ${userId} then ${projects.pinnedAt}
    else ${stateOf(projectStates.pinnedAt, userId)}
  end)`
}

/** The state of the person's own notes in the project (BES-824). */
function memoryStatusOf(userId: number, spaceId: SpaceId): SQL {
  if (spaceId === null) {
    return sql`${projects.memoryStatus}`
  }

  return sql`(case
    when ${projects.userId} = ${userId} then ${projects.memoryStatus}
    else coalesce(${stateOf(projectStates.memoryStatus, userId)}, 'idle')
  end)`
}

function isAfterCursor(
  cursor: ProjectCursor | null,
  activityAt: SQL,
): SQL | undefined {
  if (!cursor) {
    return undefined
  }

  if (cursor.sortBy === 'name') {
    return or(
      gt(projects.name, cursor.name),
      and(eq(projects.name, cursor.name), gt(projects.id, cursor.id)),
    )
  }

  const seconds = Math.floor(cursor.activityAt.getTime() / 1000)

  return or(
    sql`${activityAt} < ${seconds}`,
    and(sql`${activityAt} = ${seconds}`, lt(projects.id, cursor.id)),
  )
}

/**
 * The projects of a space that a person can open: their own ones and those
 * shared with them (BES-818). The aliases keep the values apart from the
 * columns of the project: `db.batch` on D1 reads a row by column names.
 */
export function selectOpenProjects(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
  input: ProjectListInput,
) {
  const activityAt = activityOf(userId, spaceId)
  const pinnedAt = pinOf(userId, spaceId)
  const search = input.search?.trim() ?? ''

  return db
    .select({
      project: projects,
      role: sql<ProjectRole>`${projectRoleOf(projects, userId)}`
        .as('open_role'),
      activityAt: sql<Date>`${activityAt}`
        .mapWith(projects.activityAt)
        .as('open_activity_at'),
      pinnedAt: sql<Date | null>`${pinnedAt}`
        .mapWith(projects.pinnedAt)
        .as('open_pinned_at'),
      memoryStatus: sql<ProjectMemoryStatus>`${memoryStatusOf(userId, spaceId)}`
        .as('open_memory_status'),
    })
    .from(projects)
    .where(and(
      isOpenProjectInSpace(projects, userId, spaceId),
      input.isArchived
        ? isNotNull(projects.archivedAt)
        : isNull(projects.archivedAt),
      input.isPinned === undefined
        ? undefined
        : input.isPinned
          ? sql`${pinnedAt} is not null`
          : sql`${pinnedAt} is null`,
      search ? containsLikeEscaped(projects.name, search) : undefined,
      isAfterCursor(input.cursor, activityAt),
    ))
    .orderBy(...(input.sortBy === 'name'
      ? [asc(projects.name), asc(projects.id)]
      : [sql`${activityAt} desc`, desc(projects.id)]))
    .limit(input.limit)
}
