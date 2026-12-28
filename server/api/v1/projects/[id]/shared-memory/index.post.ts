import type { SharedMemoryPayload } from '#shared/types/project-shared-memory.d'
import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  SHARED_MEMORY_LIMITS,
  sharedMemoryEntrySchema,
} from '#shared/utils/project-shared-memory'
import {
  addSharedMemoryEntries,
  loadSharedMemory,
} from '~~/server/utils/projects/shared-memory'
import {
  createSharedMemoryWriteContext,
  openSharedMemoryChange,
} from '~~/server/utils/projects/shared-memory-request'

const bodySchema = z.object({
  entries: z
    .array(sharedMemoryEntrySchema)
    .min(1)
    .max(SHARED_MEMORY_LIMITS.maxEntriesPerRequest),
  /** The chat that a message was taken from. */
  sourceChatId: z.string().min(1).max(64).optional(),
})

export default defineEventHandler(
  async (event): Promise<SharedMemoryPayload> => {
    const body = await readValidatedBody(event, bodySchema.safeParse)

    if (body.error) {
      throw createError({
        message: 'This memory cannot be saved',
        status: 400,
        why: body.error.issues[0]?.message,
      })
    }

    const request = await openSharedMemoryChange(event, 'add')
    const { db, userId, projectId } = request

    await addSharedMemoryEntries(
      await createSharedMemoryWriteContext(event, request),
      projectId,
      body.data.entries,
      body.data.sourceChatId,
    )

    return await loadSharedMemory(db, userId, projectId)
  },
)
