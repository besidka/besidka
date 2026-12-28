import { and, eq, isNull, ne, or } from 'drizzle-orm'
import type { ProjectMemoryStatus } from '#shared/types/projects.d'
import type { ProjectAutoUpdate } from '#shared/utils/project-memory-auto-update'
import * as schema from '~~/server/db/schema'
import {
  findProjectMemoryState,
  updateProjectMemoryState,
} from '~~/server/utils/projects/memory-state'
import { createProjectNotFoundError } from '~~/server/utils/projects/access'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { assertMemoryAllowed } from '~~/server/utils/spaces/memory'

type DbClient = ReturnType<typeof useDb>

export type ProjectMemoryToggleOutcome = 'disabled' | 'unchanged' | 'enabled'

export interface ProjectMemoryToggleOptions {
  forwardOnly?: boolean
}

export async function projectHasMemoryEntries(
  db: DbClient,
  projectId: string,
  userId: number,
) {
  const entry = await db.query.memoryEntries.findFirst({
    where: { userId, projectId },
    columns: { id: true },
  })

  return !!entry
}

export async function projectMemorySettledStatus(
  db: DbClient,
  projectId: string,
  userId: number,
): Promise<Extract<ProjectMemoryStatus, 'ready' | 'idle'>> {
  const hasEntries = await projectHasMemoryEntries(db, projectId, userId)

  return hasEntries ? 'ready' : 'idle'
}

/**
 * Flips only the lifecycle state of the person's notes in a project and never
 * reads chats or calls a model. Turning it off keeps the entries and the legacy
 * blob and clears the lifecycle fields. Turning it on restores `ready` or
 * `idle` from the existing entries. `enabled` means the project was disabled
 * before, the only case where the web action goes on to refresh; `unchanged`
 * means it was already on. Turning it on also moves the project's
 * automatic-update cut-over to now unless the setting is `off`, so the
 * background sweep never reads messages written while project memory was off.
 * With `forwardOnly`, turning it on first stamps the project's chats as already
 * summarized as well, for callers that do not go on to refresh.
 */
export async function applyProjectMemoryEnabled(
  projectId: string,
  userId: number,
  enabled: boolean,
  db: DbClient,
  options: ProjectMemoryToggleOptions = {},
): Promise<ProjectMemoryToggleOutcome> {
  const project = await findProjectMemoryState(db, userId, projectId)

  if (!project) {
    throw createProjectNotFoundError()
  }

  if (!enabled) {
    await updateProjectMemoryState(db, userId, project.id, {
      memoryStatus: 'disabled',
      memoryUpdatedAt: null,
      memoryDirtyAt: null,
      memoryProvider: null,
      memoryModel: null,
      memoryError: null,
    })

    return 'disabled'
  }

  if (project.memoryStatus !== 'disabled') {
    return 'unchanged'
  }

  await assertMemoryAllowed(db, project.organizationId)

  const settledStatus = await projectMemorySettledStatus(
    db,
    project.id,
    userId,
  )

  if (options.forwardOnly) {
    await db.update(schema.chats)
      .set({ projectMemorySummaryUpdatedAt: new Date() })
      .where(and(
        eq(schema.chats.projectId, project.id),
        eq(schema.chats.userId, userId),
        isInReachableSpace(schema.chats),
      ))
  }

  await updateProjectMemoryState(db, userId, project.id, {
    memoryStatus: settledStatus,
    memoryDirtyAt: null,
    memoryError: null,
  })
  await updateProjectMemoryState(
    db,
    userId,
    project.id,
    { memoryAutoUpdateEnabledAt: new Date() },
    table => or(
      isNull(table.memoryAutoUpdate),
      eq(table.memoryAutoUpdate, 'on'),
    ),
  )

  return 'enabled'
}

/**
 * Stores the per-project account-memory sharing choice explicitly as `true`
 * or `false`; `null` stays the "never chosen, shared" state of untouched
 * projects. The choice is the person's own, and a project they
 * cannot open reads as not found.
 */
export async function applyProjectUseAccountMemory(
  projectId: string,
  userId: number,
  useAccountMemory: boolean,
  db: DbClient,
) {
  const isUpdated = await updateProjectMemoryState(
    db,
    userId,
    projectId,
    { useAccountMemory },
  )

  if (!isUpdated) {
    throw createProjectNotFoundError()
  }
}

/**
 * Stores the per-project automatic-update choice: `on` or `off` override the
 * account "Generate memory from chats" switch, `inherit` (stored as NULL)
 * follows it. `memory_auto_update_enabled_at` is the project's forward-only
 * cut-over: the sweep never reads project chats at or before it. It is stamped
 * when the project becomes `on` from another state and when it returns to
 * `inherit` from `off`, so the background sweep never reads messages written
 * while automatic updates were off. Re-saving `on` or `inherit` keeps the
 * stamp, `inherit` from `on` keeps it, and `off` clears it. Each stamping write
 * is one guarded statement, so concurrent saves cannot restamp. The choice is
 * the person's own, and a project they cannot open reads as not found. Only
 * `off` is accepted while the project's organization has memory off. Never
 * reads chats and never calls a model.
 */
export async function applyProjectMemoryAutoUpdate(
  projectId: string,
  userId: number,
  autoUpdate: ProjectAutoUpdate,
  db: DbClient,
  now: Date = new Date(),
) {
  const project = await findProjectMemoryState(db, userId, projectId)

  if (!project) {
    throw createProjectNotFoundError()
  }

  if (autoUpdate !== 'off') {
    await assertMemoryAllowed(db, project.organizationId)
  }

  if (autoUpdate === 'on') {
    await updateProjectMemoryState(
      db,
      userId,
      projectId,
      { memoryAutoUpdate: 'on', memoryAutoUpdateEnabledAt: now },
      table => or(
        isNull(table.memoryAutoUpdate),
        ne(table.memoryAutoUpdate, 'on'),
      ),
    )

    return
  }

  if (autoUpdate === 'off') {
    await updateProjectMemoryState(db, userId, projectId, {
      memoryAutoUpdate: 'off',
      memoryAutoUpdateEnabledAt: null,
    })

    return
  }

  await updateProjectMemoryState(
    db,
    userId,
    projectId,
    { memoryAutoUpdate: null, memoryAutoUpdateEnabledAt: now },
    table => eq(table.memoryAutoUpdate, 'off'),
  )
  await updateProjectMemoryState(
    db,
    userId,
    projectId,
    { memoryAutoUpdate: null },
    table => eq(table.memoryAutoUpdate, 'on'),
  )
}
