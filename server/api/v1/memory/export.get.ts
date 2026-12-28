import { defineEventHandler, getQuery } from 'nuxt/server'
import { buildMemoryExport } from '~~/server/utils/memory/entries'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  resolveNamedSpace,
  resolveRequestSpace,
} from '~~/server/utils/spaces/request'

/** A plain download link sends no header, so its address names the space. */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  logger.set({ userId })

  const { space } = getQuery(event)
  const memoryExport = await buildMemoryExport({
    db: useDb(),
    userId,
    spaceId: typeof space === 'string'
      ? await resolveNamedSpace(event, userId, space)
      : await resolveRequestSpace(event, userId),
  })

  logger.set({
    attributes: {
      memoryExport: {
        entries: memoryExport.entries.length,
        projects: memoryExport.projects.length,
      },
    },
  })

  applyResponseHeaders(event, {
    'Content-Disposition': 'attachment; filename="besidka-memory-export-'
      + `${memoryExport.exportedAt.slice(0, 10)}.json"`,
    'Cache-Control': 'no-store',
  })

  return memoryExport
})
