import type { SharedMemoryPayload } from '#shared/types/project-shared-memory.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  sharedMemoryEntrySchema,
} from '#shared/utils/project-shared-memory'
import {
  loadSharedMemory,
  updateSharedMemoryEntry,
} from '~~/server/utils/projects/shared-memory'
import {
  createSharedMemoryWriteContext,
  openSharedMemoryChange,
} from '~~/server/utils/projects/shared-memory-request'

export default defineEventHandler(
  async (event): Promise<SharedMemoryPayload> => {
    const body = await readValidatedBody(
      event,
      sharedMemoryEntrySchema.safeParse,
    )

    if (body.error) {
      throw createError({
        message: 'This memory cannot be saved',
        status: 400,
        why: body.error.issues[0]?.message,
      })
    }

    const request = await openSharedMemoryChange(event, 'edit')
    const { db, userId, projectId, entryId } = request

    await updateSharedMemoryEntry(
      await createSharedMemoryWriteContext(event, request),
      projectId,
      entryId,
      body.data,
    )

    return await loadSharedMemory(db, userId, projectId)
  },
)
