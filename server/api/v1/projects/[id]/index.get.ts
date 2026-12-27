import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveLegacyProjectMemory } from '~~/server/utils/projects/legacy-memory'
import { resolveProjectMemoryDisplayStatus } from '~~/server/utils/projects/memory'
import { loadVisibleProject } from '~~/server/utils/projects/view'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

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

  if (project.role !== 'owner') {
    return project
  }

  const legacyMemory = await db.query.projects.findFirst({
    where: { id: project.id, userId, RAW: isInReachableSpace },
    columns: { id: true, memory: true, memoryMigratedAt: true },
  })

  return {
    ...project,
    memory: legacyMemory
      ? await resolveLegacyProjectMemory(legacyMemory, userId, db, logger)
      : null,
    memoryStatus: await resolveProjectMemoryDisplayStatus(
      project.memoryStatus,
      project.id,
      logger,
    ),
  }
})
