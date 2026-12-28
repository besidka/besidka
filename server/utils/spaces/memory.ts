import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import {
  assertFeatureGroupAllowed,
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import type { SQL } from 'drizzle-orm'
import type { MemoryRuntimeSettings } from '~~/server/utils/memory/runtime-settings'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { isOpenProject } from '~~/server/utils/projects/access'
import {
  isInReachableSpace,
  isInSpace,
} from '~~/server/utils/spaces/filters'

/**
 * Which private memory is where (BES-792, BES-824). An entry without a
 * project belongs to the space in `organization_id`: null is the personal
 * memory, a number is what the person keeps inside that organization. An
 * entry of a project follows the project, which can be shared, and is still
 * private to the person in `user_id`. Every query keeps the check of the
 * user next to these filters. The memory that people of a project share is
 * another table, see `server/utils/projects/shared-memory.ts`.
 */

type DbClient = ReturnType<typeof useDb>

function hasProject(condition: SQL): SQL {
  const { memoryEntries, projects } = schema

  return sql`(${memoryEntries.projectId} is not null and exists (
    select 1 from ${projects}
    where ${projects.id} = ${memoryEntries.projectId}
      and ${condition}
  ))`
}

function isOfOpenProject(): SQL {
  const { memoryEntries, projects } = schema

  return isOpenProject(projects, memoryEntries.userId)
}

/** Memory of exactly this space that is in no project. */
export function isAccountMemoryInSpace(spaceId: SpaceId): SQL {
  const { memoryEntries } = schema

  return sql`(${memoryEntries.projectId} is null
    and ${isInSpace(memoryEntries, spaceId)})`
}

/** The person can open the entry by its id now. */
export function isMemoryEntryInReachableSpace(): SQL {
  const { memoryEntries } = schema

  return sql`((${memoryEntries.projectId} is null
    and ${isInReachableSpace(memoryEntries)})
    or ${hasProject(isOfOpenProject())})`
}

/** Everything of the person in one space that they can open now. */
export function isMemoryEntryInSpace(spaceId: SpaceId): SQL {
  const { projects } = schema

  return sql`(${isAccountMemoryInSpace(spaceId)}
    or ${hasProject(sql`${projects.organizationId} is ${spaceId}
      and ${isOfOpenProject()}`)})`
}

/** `isMemoryEntryInSpace` for a caller that names a space. */
export function isMemoryEntryInGivenSpace(spaceId: SpaceId | undefined): SQL {
  return spaceId === undefined
    ? isMemoryEntryInReachableSpace()
    : isMemoryEntryInSpace(spaceId)
}

/**
 * Everything the person has in one space, also the notes of a project that
 * they cannot open any more. Only for an export and for deleting everything:
 * a list shows what is open.
 */
export function isMemoryEntryKeptInSpace(spaceId: SpaceId): SQL {
  const { memoryEntries, projects } = schema

  return sql`(${isAccountMemoryInSpace(spaceId)}
    or ${hasProject(isInSpace({
      organizationId: projects.organizationId,
      userId: memoryEntries.userId,
    }, spaceId))})`
}

/** The space of an account entry in the `where` of a relational query. */
export function memorySpaceWhere(spaceId: SpaceId) {
  return spaceId === null ? { isNull: true as const } : spaceId
}

/**
 * The memory settings are the person's own and count in every space. An
 * organization that turned memory off has none in its chats.
 */
export function resolveChatMemorySettings(
  settings: MemoryRuntimeSettings,
  policy: OrganizationPolicy | null,
): MemoryRuntimeSettings {
  return isFeatureGroupOff(policy, 'memory')
    ? { ...settings, memoryEnabled: false }
    : settings
}

/**
 * Refuses to write memory in an organization that turned memory off. Reading,
 * deleting and turning it off for a project stay possible.
 */
export async function assertMemoryAllowed(
  db: DbClient,
  spaceId: SpaceId,
): Promise<void> {
  assertFeatureGroupAllowed(
    await loadOrganizationPolicy(db, spaceId),
    'memory',
  )
}
