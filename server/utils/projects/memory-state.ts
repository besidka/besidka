import type { SQL } from 'drizzle-orm'
import { and, eq, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  findOpenProject,
  isOpenProject,
} from '~~/server/utils/projects/access'

/**
 * The state and the settings of one person's private notes in a project
 * (BES-824). The owner has them on the project, and everybody else who can
 * open it has them in `project_states`, in columns of the same names. This
 * file is the only place that knows the difference. The notes are in
 * `memory_entries`, under the person and the project.
 */

type DbClient = ReturnType<typeof useDb>

type ProjectRow = typeof schema.projects.$inferSelect

type StateTable = typeof schema.projects | typeof schema.projectStates

export type ProjectMemorySettings = Pick<
  ProjectRow,
  | 'memoryStatus'
  | 'memoryUpdatedAt'
  | 'memoryDirtyAt'
  | 'memoryProvider'
  | 'memoryModel'
  | 'memoryError'
  | 'useAccountMemory'
  | 'memoryAutoUpdate'
  | 'memoryAutoUpdateEnabledAt'
>

export type ProjectMemoryState = ProjectMemorySettings
  & Pick<
    ProjectRow,
    'id' | 'organizationId' | 'memory' | 'memoryMigratedAt'
  >

const NEW_STATE: ProjectMemorySettings = {
  memoryStatus: 'idle',
  memoryUpdatedAt: null,
  memoryDirtyAt: null,
  memoryProvider: null,
  memoryModel: null,
  memoryError: null,
  useAccountMemory: null,
  memoryAutoUpdate: null,
  memoryAutoUpdateEnabledAt: null,
}

function toSettings(
  row: ProjectMemorySettings | null | undefined,
): ProjectMemorySettings {
  if (!row) {
    return NEW_STATE
  }

  return {
    memoryStatus: row.memoryStatus,
    memoryUpdatedAt: row.memoryUpdatedAt,
    memoryDirtyAt: row.memoryDirtyAt,
    memoryProvider: row.memoryProvider,
    memoryModel: row.memoryModel,
    memoryError: row.memoryError,
    useAccountMemory: row.useAccountMemory,
    memoryAutoUpdate: row.memoryAutoUpdate,
    memoryAutoUpdateEnabledAt: row.memoryAutoUpdateEnabledAt,
  }
}

/**
 * For a project that is loaded already. The old memory text of a project was
 * written from the chats of its owner, so nobody else ever gets it.
 */
export async function loadProjectMemoryState(
  db: DbClient,
  userId: number,
  project: ProjectMemoryState & Pick<ProjectRow, 'userId'>,
): Promise<ProjectMemoryState> {
  const { id, organizationId } = project

  if (project.userId === userId) {
    return {
      id,
      organizationId,
      memory: project.memory,
      memoryMigratedAt: project.memoryMigratedAt,
      ...toSettings(project),
    }
  }

  const state = await db.query.projectStates.findFirst({
    where: { projectId: id, userId },
  })

  return {
    id,
    organizationId,
    memory: null,
    memoryMigratedAt: null,
    ...toSettings(state),
  }
}

/** Null when the person cannot open the project. */
export async function findProjectMemoryState(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<ProjectMemoryState | null> {
  const project = await findOpenProject(db, userId, projectId)

  return project ? await loadProjectMemoryState(db, userId, project) : null
}

/**
 * Writes where the person has their state now. `condition` gets the table, so
 * one guard works for both. False means that nothing was changed: the person
 * cannot open the project, or the condition did not hold.
 */
export async function updateProjectMemoryState(
  db: DbClient,
  userId: number,
  projectId: string,
  values: Partial<ProjectMemorySettings>,
  condition?: (table: StateTable) => SQL | undefined,
): Promise<boolean> {
  const { projects, projectStates } = schema
  const owned = await db.update(projects)
    .set(values)
    .where(and(
      eq(projects.id, projectId),
      isOpenProject(projects, userId, 'owner'),
      condition?.(projects),
    ))
    .returning({ id: projects.id })

  if (owned.length > 0) {
    return true
  }

  const isOpenToPerson = sql`${eq(projects.id, projectId)}
    and ${projects.userId} <> ${userId}
    and ${projects.organizationId} is not null
    and ${isOpenProject(projects, userId)}`
  const now = Math.floor(Date.now() / 1000)

  await db.run(sql`
    insert into ${projectStates} (
      project_id, organization_id, user_id, created_at, updated_at
    )
    select ${projects.id}, ${projects.organizationId}, ${userId},
      ${now}, ${now}
    from ${projects} where ${isOpenToPerson}
    on conflict (project_id, user_id) do nothing
  `)

  const own = await db.update(projectStates)
    .set(values)
    .where(and(
      eq(projectStates.projectId, projectId),
      eq(projectStates.userId, userId),
      sql`exists (select 1 from ${projects} where ${isOpenToPerson})`,
      condition?.(projectStates),
    ))
    .returning({ id: projectStates.id })

  return own.length > 0
}

/**
 * The value of the person who owns the chat, for a statement that has
 * `chats`, `projects` and `project_states` joined, see
 * `projectChatSweepCondition`.
 */
export function ownMemoryState(
  column:
    | 'memoryStatus'
    | 'memoryAutoUpdate'
    | 'memoryAutoUpdateEnabledAt',
): SQL {
  const { chats, projects, projectStates } = schema
  const stateOfOthers = column === 'memoryStatus'
    ? sql`coalesce(${projectStates[column]}, 'idle')`
    : sql`${projectStates[column]}`

  return sql`case when ${projects.userId} = ${chats.userId}
    then ${projects[column]} else ${stateOfOthers} end`
}

/** The joins that `ownMemoryState` needs. */
export function joinsProjectOfChat(): SQL | undefined {
  const { chats, projects } = schema

  return and(
    eq(chats.projectId, projects.id),
    isOpenProject(projects, chats.userId),
  )
}

export function joinsStateOfChat(): SQL | undefined {
  const { chats, projectStates } = schema

  return and(
    eq(projectStates.projectId, chats.projectId),
    eq(projectStates.userId, chats.userId),
  )
}
