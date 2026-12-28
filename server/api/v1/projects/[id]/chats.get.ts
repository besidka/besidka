import { and, desc, eq, isNotNull, isNull, lt, or } from 'drizzle-orm'
import { createError } from 'evlog'
import * as schema from '~~/server/db/schema'
import { buildChatSharedColumn } from '~~/server/utils/chats/share'
import {
  createHistoryCursor,
  parseHistoryCursor,
} from '~~/server/utils/chats/history/cursor'
import { parsePaginationLimit } from '~~/server/utils/pagination/limit'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  joinsOpenProject,
  openProjectId,
} from '~~/server/utils/projects/access'
import { loadVisibleProject } from '~~/server/utils/projects/view'

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100
const MAX_PINNED = 50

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
  const query = getQuery(event)
  const cursor = query.cursor as string | undefined
  const limit = parsePaginationLimit(
    query.limit as string | undefined,
    DEFAULT_LIMIT,
    MAX_LIMIT,
  )
  const parsedCursor = parseHistoryCursor(cursor)

  const cursorFilter = parsedCursor
    ? or(
      lt(schema.chats.activityAt, parsedCursor.activityAt),
      and(
        eq(schema.chats.activityAt, parsedCursor.activityAt),
        lt(schema.chats.id, parsedCursor.id),
      ),
    )
    : undefined

  const pinnedQuery = db.select({
    id: schema.chats.id,
    slug: schema.chats.slug,
    title: schema.chats.title,
    createdAt: schema.chats.createdAt,
    activityAt: schema.chats.activityAt,
    pinnedAt: schema.chats.pinnedAt,
    memoryExcluded: schema.chats.memoryExcluded,
    projectId: openProjectId,
    projectName: schema.projects.name,
    shared: buildChatSharedColumn(),
  })
    .from(schema.chats)
    .leftJoin(
      schema.projects,
      joinsOpenProject(userId),
    )
    .where(and(
      eq(schema.chats.userId, userId),
      eq(schema.chats.projectId, project.id),
      isNotNull(schema.chats.pinnedAt),
    ))
    .orderBy(desc(schema.chats.pinnedAt))
    .limit(MAX_PINNED)

  const chatsQuery = db.select({
    id: schema.chats.id,
    slug: schema.chats.slug,
    title: schema.chats.title,
    createdAt: schema.chats.createdAt,
    activityAt: schema.chats.activityAt,
    pinnedAt: schema.chats.pinnedAt,
    memoryExcluded: schema.chats.memoryExcluded,
    projectId: openProjectId,
    projectName: schema.projects.name,
    shared: buildChatSharedColumn(),
  })
    .from(schema.chats)
    .leftJoin(
      schema.projects,
      joinsOpenProject(userId),
    )
    .where(and(
      eq(schema.chats.userId, userId),
      eq(schema.chats.projectId, project.id),
      isNull(schema.chats.pinnedAt),
      cursorFilter,
    ))
    .orderBy(desc(schema.chats.activityAt), desc(schema.chats.id))
    .limit(limit)

  const [pinned, chats] = await db.batch([pinnedQuery, chatsQuery])

  const lastChat = chats[chats.length - 1]
  const nextCursor = chats.length === limit && lastChat
    ? createHistoryCursor(lastChat)
    : null

  return {
    project,
    pinned,
    chats,
    nextCursor,
  }
})
