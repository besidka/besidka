import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveLegacyProjectMemory } from '~~/server/utils/projects/legacy-memory'
import { resolveProjectMemoryDisplayStatus } from '~~/server/utils/projects/memory'
import { findProjectMemoryState } from '~~/server/utils/projects/memory-state'
import { loadVisibleProject } from '~~/server/utils/projects/view'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const params = z.object({
    id: z.string().nonempty(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)

  logger.set({ userId, projectId: params.data.id })

  const project = await loadVisibleProject(db, userId, params.data.id)
  const memoryState = await findProjectMemoryState(db, userId, project.id)

  return {
    ...project,
    memory: memoryState
      ? await resolveLegacyProjectMemory(memoryState, userId, db, logger)
      : null,
    memoryStatus: await resolveProjectMemoryDisplayStatus(
      project.memoryStatus,
      project.id,
      userId,
      logger,
    ),
  }
})
