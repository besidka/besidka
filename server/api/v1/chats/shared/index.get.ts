import { and, desc, eq, lt, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { buildActiveShareFilter } from '~~/server/utils/chats/share-management'
import {
  createHistoryCursor,
  parseHistoryCursor,
} from '~~/server/utils/chats/history/cursor'
import { parsePaginationLimit } from '~~/server/utils/pagination/limit'
import { defineEventHandler, getQuery } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  joinsOpenProject,
  openProjectId,
} from '~~/server/utils/projects/access'
import { isInSpace } from '~~/server/utils/spaces/filters'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

const DEFAULT_LIMIT = 30
const MAX_LIMIT = 100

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

  const db = useDb()
  const userId = parseInt(session.user.id)
  const organizationId = await resolveRequestSpace(event, userId)
  const parsedCursor = parseHistoryCursor(cursor)
  const now = new Date()

  logger.set({ userId, hasCursor: !!parsedCursor, limit })

  const cursorFilter = parsedCursor
    ? or(
      lt(schema.chats.activityAt, parsedCursor.activityAt),
      and(
        eq(schema.chats.activityAt, parsedCursor.activityAt),
        lt(schema.chats.id, parsedCursor.id),
      ),
    )
    : undefined

  const chats = await db.select({
    id: schema.chats.id,
    slug: schema.chats.slug,
    title: schema.chats.title,
    createdAt: schema.chats.createdAt,
    activityAt: schema.chats.activityAt,
    pinnedAt: schema.chats.pinnedAt,
    memoryExcluded: schema.chats.memoryExcluded,
    projectId: openProjectId,
    projectName: schema.projects.name,
    shareSlug: schema.chatShares.slug,
    expiresAt: schema.chatShares.expiresAt,
    showAuthorAvatar: schema.chatShares.showAuthorAvatar,
    allowBranch: schema.chatShares.allowBranch,
  })
    .from(schema.chats)
    .innerJoin(
      schema.chatShares,
      eq(schema.chatShares.chatId, schema.chats.id),
    )
    .leftJoin(
      schema.projects,
      joinsOpenProject(userId),
    )
    .where(and(
      eq(schema.chats.userId, userId),
      isInSpace(schema.chats, organizationId),
      buildActiveShareFilter(now),
      cursorFilter,
    ))
    .orderBy(desc(schema.chats.activityAt), desc(schema.chats.id))
    .limit(limit)

  const sharedChats = chats.map((chat) => {
    return { ...chat, shared: true }
  })

  const lastChat = sharedChats[sharedChats.length - 1]
  const nextCursor = sharedChats.length === limit && lastChat
    ? createHistoryCursor(lastChat)
    : null

  return {
    chats: sharedChats,
    nextCursor,
  }
})
