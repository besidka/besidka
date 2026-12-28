import type { ProjectRole } from '#shared/utils/project-sharing'
import type * as schema from '~~/server/db/schema'
import { requireOpenProject } from '~~/server/utils/projects/access'
import {
  loadInstructionsAuthor,
} from '~~/server/utils/projects/instructions-author'
import {
  findOwnActivityAt,
  findProjectState,
} from '~~/server/utils/projects/state'

type DbClient = ReturnType<typeof useDb>

type ProjectRow = typeof schema.projects.$inferSelect

/**
 * What the page of a project gets (BES-818). A person who does not own the
 * project gets no memory, because it is built from the owner's chats, and
 * their own pin and activity instead of the owner's.
 */
export function toVisibleProject(
  project: ProjectRow,
  own: {
    role: ProjectRole
    activityAt: Date
    pinnedAt: Date | null
  },
) {
  const isOwner = own.role === 'owner'

  return {
    id: project.id,
    organizationId: project.organizationId,
    name: project.name,
    role: own.role,
    audience: project.audience,
    instructions: project.instructions,
    instructionsVersion: project.instructionsVersion ?? 0,
    instructionsUpdatedAt: project.instructionsUpdatedAt,
    memory: isOwner ? project.memory : null,
    memoryStatus: isOwner ? project.memoryStatus : 'idle' as const,
    memoryUpdatedAt: isOwner ? project.memoryUpdatedAt : null,
    memoryDirtyAt: isOwner ? project.memoryDirtyAt : null,
    memoryProvider: isOwner ? project.memoryProvider : null,
    memoryModel: isOwner ? project.memoryModel : null,
    memoryError: isOwner ? project.memoryError : null,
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
  const author = await loadInstructionsAuthor(db, project)

  return {
    ...toVisibleProject(project, {
      role: project.role,
      activityAt: isOwner
        ? project.activityAt
        : await findOwnActivityAt(db, userId, project, state),
      pinnedAt: isOwner ? project.pinnedAt : state?.pinnedAt ?? null,
    }),
    instructionsUpdatedByName: author?.name ?? null,
  }
}
