import { parsePaginationLimit } from '~~/server/utils/pagination/limit'
import {
  createProjectsCursor,
  parseProjectsCursor,
} from '~~/server/utils/projects/cursor'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import type { ProjectListInput } from '~~/server/utils/projects/list'
import { selectOpenProjects } from '~~/server/utils/projects/list'
import { toVisibleProject } from '~~/server/utils/projects/view'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 100
const MAX_PINNED = 50

type OpenProjectRow = Awaited<ReturnType<typeof selectOpenProjects>>[number]

function toPage(
  rows: OpenProjectRow[],
  limit: number,
  sortBy: 'activity' | 'name',
) {
  const projects = rows.map(row => toVisibleProject(row.project, row))
  const lastProject = projects[projects.length - 1]

  return {
    projects,
    nextCursor: projects.length === limit && lastProject
      ? createProjectsCursor(lastProject, sortBy)
      : null,
  }
}

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const query = getQuery(event)
  const cursor = query.cursor as string | undefined
  const limit = parsePaginationLimit(
    query.limit as string | undefined,
    DEFAULT_LIMIT,
    MAX_LIMIT,
  )
  const search = (query.search as string | undefined)?.trim() ?? ''
  const sortBy = (query.sortBy as string | undefined) === 'name'
    ? 'name'
    : 'activity'
  const archived = query.archived === 'true'

  const db = useDb()
  const userId = parseInt(session.user.id)
  const organizationId = await resolveRequestSpace(event, userId)
  const parsedCursor = parseProjectsCursor(cursor, sortBy)

  logger.set({
    userId,
    sortBy,
    archived,
    hasSearch: search.length >= 1,
    hasCursor: !!parsedCursor,
    limit,
  })

  const input: Omit<ProjectListInput, 'isPinned' | 'limit'> = {
    sortBy,
    isArchived: archived,
    search,
    cursor: parsedCursor,
  }
  const projectsQuery = selectOpenProjects(db, userId, organizationId, {
    ...input,
    isPinned: false,
    limit,
  })

  if (parsedCursor) {
    return {
      pinned: [],
      ...toPage(await projectsQuery, limit, sortBy),
    }
  }

  const pinnedQuery = selectOpenProjects(db, userId, organizationId, {
    ...input,
    isPinned: true,
    limit: MAX_PINNED,
  })
  const [pinned, rows] = await db.batch([pinnedQuery, projectsQuery])

  return {
    pinned: pinned.map(row => toVisibleProject(row.project, row)),
    ...toPage(rows, limit, sortBy),
  }
})
