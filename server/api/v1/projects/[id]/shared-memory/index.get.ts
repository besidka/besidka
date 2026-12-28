import type { SharedMemoryPayload } from '#shared/types/project-shared-memory.d'
import { defineEventHandler } from 'nuxt/server'
import { loadSharedMemory } from '~~/server/utils/projects/shared-memory'
import {
  openSharedMemory,
} from '~~/server/utils/projects/shared-memory-request'

export default defineEventHandler(
  async (event): Promise<SharedMemoryPayload> => {
    const { db, userId, projectId } = await openSharedMemory(event)

    return await loadSharedMemory(db, userId, projectId)
  },
)
