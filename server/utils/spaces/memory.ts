import type { SQL } from 'drizzle-orm'
import type { MemoryRuntimeSettings } from '~~/server/utils/memory/runtime-settings'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  isInReachableSpace,
  isInSpace,
} from '~~/server/utils/spaces/filters'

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
 * one of them. So an organization chat outside a project has no memory.
 */
export function resolveChatMemorySettings(
  settings: MemoryRuntimeSettings,
  chat: MemorySpaceChat,
): MemoryRuntimeSettings {
  return chat.organizationId === null || chat.projectId !== null
    ? settings
    : { ...settings, memoryEnabled: false }
}

/** `useAccountMemory` of a send: always off in an organization chat. */
export function resolveChatAccountMemory(
  chat: MemorySpaceChat,
): boolean | null {
  return chat.organizationId === null
    ? chat.project?.useAccountMemory ?? null
    : false
}
