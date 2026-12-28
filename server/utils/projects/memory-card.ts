import type { ProjectMemoryCardResponse } from '#shared/types/project-memory.d'
import { MEMORY_SETTING_DEFAULTS } from '#shared/utils/memory-policy'
import { resolveProjectAutoUpdate } from '#shared/utils/project-memory-auto-update'
import {
  getMemoryEntryLimits,
  groupMemoryEntries,
  listMemoryEntries,
} from '~~/server/utils/memory/entries'
import { resolveProjectMemoryDisplayStatus } from '~~/server/utils/projects/memory'
import type { ProjectMemoryLogger } from '~~/server/utils/projects/memory-lease'
import { noopProjectMemoryLogger } from '~~/server/utils/projects/memory-lease'
import { createProjectNotFoundError } from '~~/server/utils/projects/access'
import { findProjectMemoryState } from '~~/server/utils/projects/memory-state'

type DbClient = ReturnType<typeof useDb>

/**
 * The card of the person's private notes in a project: the lifecycle of the
 * notes plus the entries, grouped like the account memory list. The legacy
 * blob is exposed while it is non-blank and not marked migrated, even when
 * entries already exist, so an unconverted blob never vanishes from the card;
 * `usesEntries` (marker or any entry) decides injection. The automatic-update
 * fields carry the project's own choice, whether it is effective after the
 * account switch, and which of the two decided. It never
 * holds anything of another person, and a project that the person cannot open
 * reads as not found.
 */
export async function buildProjectMemoryCard(
  projectId: string,
  userId: number,
  db: DbClient,
  logger: ProjectMemoryLogger = noopProjectMemoryLogger,
): Promise<ProjectMemoryCardResponse> {
  const project = await findProjectMemoryState(db, userId, projectId)

  if (!project) {
    throw createProjectNotFoundError()
  }

  const settings = await db.query.userSettings.findFirst({
    where: { userId },
    columns: {
      memoryEnabled: true,
      memoryExtractionEnabled: true,
      memoryExtractionEnabledAt: true,
    },
  })
  const autoUpdate = resolveProjectAutoUpdate(project, settings)
  const entries = await listMemoryEntries({
    db,
    userId,
    scope: { kind: 'project', projectId: project.id },
  })
  const usesEntries = !!project.memoryMigratedAt || entries.length > 0
  const legacyMemory = !project.memoryMigratedAt && project.memory?.trim()
    ? project.memory
    : null

  return {
    projectId: project.id,
    memoryStatus: await resolveProjectMemoryDisplayStatus(
      project.memoryStatus,
      project.id,
      userId,
      logger,
    ),
    memoryUpdatedAt: project.memoryUpdatedAt?.toISOString() ?? null,
    memoryDirtyAt: project.memoryDirtyAt?.toISOString() ?? null,
    memoryProvider: project.memoryProvider,
    memoryModel: project.memoryModel,
    memoryError: project.memoryError,
    usesEntries,
    useAccountMemory: project.useAccountMemory
      ?? MEMORY_SETTING_DEFAULTS.useAccountMemory,
    legacyMemory,
    autoUpdate: autoUpdate.autoUpdate,
    effectiveAutoUpdate: autoUpdate.isEffective,
    autoUpdateSource: autoUpdate.source,
    total: entries.length,
    limits: getMemoryEntryLimits(),
    groups: groupMemoryEntries(entries),
  }
}
