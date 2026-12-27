import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import {
  assertFeatureGroupAllowed,
  isFeatureGroupOff,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { resolveProjectSpace } from '~~/server/utils/spaces/key-scope'
import type { SQL } from 'drizzle-orm'
import type { MemoryRuntimeSettings } from '~~/server/utils/memory/runtime-settings'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  isInReachableSpace,
  isInSpace,
} from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

function isInProjectWhere(condition: SQL): SQL {
  const { memoryEntries, projects } = schema

  return sql`(${memoryEntries.projectId} is null or exists (
    select 1 from ${projects}
    where ${projects.id} = ${memoryEntries.projectId}
      and ${projects.userId} = ${memoryEntries.userId}
      and ${condition}
  ))`
}

/**
 * A memory entry has no space of its own. An account entry is personal, and
 * a project entry follows its project.
 */
export function isMemoryEntryInReachableSpace(): SQL {
  return isInProjectWhere(isInReachableSpace(schema.projects))
}

export function isMemoryEntryInPersonalSpace(): SQL {
  return isInProjectWhere(isInSpace(schema.projects, null))
}

interface MemorySpaceChat {
  organizationId: SpaceId
  projectId: string | null
  project?: { useAccountMemory: boolean | null } | null
}

/**
 * Account memory is about the person and stays in the personal space: a chat
 * of an organization neither reads nor writes it, whatever the settings say.
 * Memory of a project works in both spaces, because the project belongs to
 * one of them, unless its organization turned memory off. So an organization
 * chat outside a project has no memory.
 */
export function resolveChatMemorySettings(
  settings: MemoryRuntimeSettings,
  chat: MemorySpaceChat,
  policy: OrganizationPolicy | null,
): MemoryRuntimeSettings {
  const canUseMemory = chat.organizationId === null
    || (chat.projectId !== null && !isFeatureGroupOff(policy, 'memory'))

  return canUseMemory ? settings : { ...settings, memoryEnabled: false }
}

/** `useAccountMemory` of a send: always off in an organization chat. */
export function resolveChatAccountMemory(
  chat: MemorySpaceChat,
): boolean | null {
  return chat.organizationId === null
    ? chat.project?.useAccountMemory ?? null
    : false
}

/**
 * Refuses to write memory of a project whose organization turned memory off.
 * Reading, deleting and turning it off for the project stay possible. No
 * project means account memory, which belongs to the person.
 */
export async function assertProjectMemoryAllowed(
  db: DbClient,
  userId: number,
  projectId: string | null | undefined,
): Promise<void> {
  assertFeatureGroupAllowed(
    await loadOrganizationPolicy(
      db,
      await resolveProjectSpace(db, userId, projectId),
    ),
    'memory',
  )
}
