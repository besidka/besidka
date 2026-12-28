import type { ProjectMemoryStatus } from '#shared/types/projects.d'
import type { ProjectRole } from '#shared/utils/project-sharing'
import type * as schema from '~~/server/db/schema'
import type { ProjectMemoryState } from '~~/server/utils/projects/memory-state'
import { requireOpenProject } from '~~/server/utils/projects/access'
import {
  loadInstructionsAuthor,
} from '~~/server/utils/projects/instructions-author'
import {
  loadProjectMemoryState,
} from '~~/server/utils/projects/memory-state'
import {
  findOwnActivityAt,
  findProjectState,
} from '~~/server/utils/projects/state'

type DbClient = ReturnType<typeof useDb>

type ProjectRow = typeof schema.projects.$inferSelect

/**
 * What the page of a project gets (BES-818). A person who does not own the
 * project gets their own pin, activity and memory instead of the owner's. A
 * list has only the status of the memory.
 */
export function toVisibleProject(
  project: ProjectRow,
  own: {
    role: ProjectRole
    activityAt: Date
    pinnedAt: Date | null
    memoryStatus: ProjectMemoryStatus
    memory?: ProjectMemoryState
  },
) {
  const memory = own.memory ?? (own.role === 'owner' ? project : null)

  return {
    id: project.id,
    organizationId: project.organizationId,
    name: project.name,
    role: own.role,
    audience: project.audience,
    instructions: project.instructions,
    instructionsVersion: project.instructionsVersion ?? 0,
    instructionsUpdatedAt: project.instructionsUpdatedAt,
    memory: memory?.memory ?? null,
    memoryStatus: own.memoryStatus,
    memoryUpdatedAt: memory?.memoryUpdatedAt ?? null,
    memoryDirtyAt: memory?.memoryDirtyAt ?? null,
    memoryProvider: memory?.memoryProvider ?? null,
    memoryModel: memory?.memoryModel ?? null,
    memoryError: memory?.memoryError ?? null,
    pinnedAt: own.pinnedAt,
    archivedAt: project.archivedAt,
    activityAt: own.activityAt,
    createdAt: project.createdAt,
  }
}

/** One project for the person who opened it, see `toVisibleProject`. */
export async function loadVisibleProject(
  db: DbClient,
  userId: number,
  projectId: string,
) {
  const project = await requireOpenProject(db, userId, projectId)
  const isOwner = project.role === 'owner'
  const state = isOwner ? null : await findProjectState(db, userId, project.id)
  const memory = await loadProjectMemoryState(db, userId, project)
  const author = await loadInstructionsAuthor(db, project)

  return {
    ...toVisibleProject(project, {
      role: project.role,
      activityAt: isOwner
        ? project.activityAt
        : await findOwnActivityAt(db, userId, project, state),
      pinnedAt: isOwner ? project.pinnedAt : state?.pinnedAt ?? null,
      memoryStatus: memory.memoryStatus,
      memory,
    }),
    instructionsUpdatedByName: author?.name ?? null,
  }
}
