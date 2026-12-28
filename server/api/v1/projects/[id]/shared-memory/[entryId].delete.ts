import type { SharedMemoryPayload } from '#shared/types/project-shared-memory.d'
import { defineEventHandler } from 'nuxt/server'
import {
  deleteSharedMemoryEntry,
  loadSharedMemory,
} from '~~/server/utils/projects/shared-memory'
import {
  openSharedMemoryChange,
} from '~~/server/utils/projects/shared-memory-request'

export default defineEventHandler(
  async (event): Promise<SharedMemoryPayload> => {
    const { db, userId, projectId, entryId } = await openSharedMemoryChange(
      event,
      'delete',
    )

    await deleteSharedMemoryEntry(db, userId, projectId, entryId)

    return await loadSharedMemory(db, userId, projectId)
  },
)
