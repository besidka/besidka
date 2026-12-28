import type { Serialize } from 'nitropack/types'
import type { HistoryChat } from '#shared/types/history.d'
import type {
  ProjectAudience,
  ProjectRole,
} from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'

export type ProjectMemoryStatus = NonNullable<
  typeof schema.projects.$inferSelect['memoryStatus']
>

type ProjectRow = Pick<
  typeof schema.projects.$inferSelect,
  'id'
  | 'name'
  | 'instructions'
  | 'memory'
  | 'memoryStatus'
  | 'memoryUpdatedAt'
  | 'memoryDirtyAt'
  | 'memoryProvider'
  | 'memoryModel'
  | 'memoryError'
  | 'pinnedAt'
  | 'archivedAt'
  | 'activityAt'
  | 'createdAt'
>

export type Project = Serialize<ProjectRow> & {
  /** Sent with one opened project: the space that the page has to show. */
  organizationId?: number | null
  /** What the person who asked can do. Missing means their own project. */
  role?: ProjectRole
  /** Null for a project that only its owner can open. */
  audience?: ProjectAudience | null
  /** Sent back with a change of the instructions, to notice a newer one. */
  instructionsVersion?: number
  instructionsUpdatedAt?: string | null
  instructionsUpdatedByName?: string | null
}

export interface ProjectsResponse {
  projects: Project[]
  pinned: Project[]
  nextCursor: string | null
}

export interface ProjectChatsResponse {
  project: Project
  pinned: HistoryChat[]
  chats: HistoryChat[]
  nextCursor: string | null
}
