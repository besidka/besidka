import { eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { ulid } from 'ulid'
import * as schema from '~~/server/db/schema'
import {
  durationToExpiresAt,
  syncChatShareFiles,
} from '~~/server/utils/chats/share'
import {
  defineEventHandler,
  readValidatedBody,
} from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'
import { createGoogleDataShareOptInError } from '~~/server/utils/google/data-guard'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const paramsRules = z.object({
  slug: z.ulid(),
})

const bodyRules = z.object({
  duration: z.enum(['hour', 'day', 'week', 'month', 'year', 'never']),
  indexable: z.boolean(),
  showFiles: z.boolean(),
  showMetadata: z.boolean(),
  showAuthorAvatar: z.boolean(),
  allowBranch: z.boolean(),
  includeGoogleContent: z.boolean().optional(),
})

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const params = paramsRules.safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const body = await readValidatedBody(event, bodyRules.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)

  logger.set({
    userId,
    chatSlug: params.data.slug,
    duration: body.data.duration,
  })

  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      googleDataAt: true,
    },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found',
      status: 404,
    })
  }

  if (chat.googleDataAt) {
    if (body.data.includeGoogleContent !== true) {
      throw createGoogleDataShareOptInError()
    }

    logger.set({
      chatId: chat.id,
      attributes: { googleDataGuard: { shareOptIn: true } },
    })
  }

  const holdsGoogleData = !!chat.googleDataAt
  const indexable = body.data.indexable && !holdsGoogleData
  const googleOptInAt = holdsGoogleData ? new Date() : null
  const expiresAt = durationToExpiresAt(body.data.duration)
  const freshSlug = ulid()
  const nowInSeconds = Math.floor(Date.now() / 1000)
  const slugAfterReshare = sql`CASE
    WHEN ${schema.chatShares.expiresAt} IS NOT NULL
      AND ${schema.chatShares.expiresAt} <= ${nowInSeconds}
    THEN ${freshSlug}
    ELSE ${schema.chatShares.slug}
  END`

  const shareRow = await db
    .insert(schema.chatShares)
    .values({
      chatId: chat.id,
      indexable,
      showFiles: body.data.showFiles,
      showMetadata: body.data.showMetadata,
      showAuthorAvatar: body.data.showAuthorAvatar,
      allowBranch: body.data.allowBranch,
      googleOptInAt,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: schema.chatShares.chatId,
      set: {
        slug: slugAfterReshare,
        revoked: false,
        indexable,
        showFiles: body.data.showFiles,
        showMetadata: body.data.showMetadata,
        showAuthorAvatar: body.data.showAuthorAvatar,
        allowBranch: body.data.allowBranch,
        googleOptInAt,
        expiresAt,
        updatedAt: new Date(),
      },
    })
    .returning({
      id: schema.chatShares.id,
      slug: schema.chatShares.slug,
    })
    .get()

  if (!shareRow.slug) {
    throw createError({
      message: 'Failed to generate a share link',
      status: 500,
      why: 'Share row is missing a slug after upsert',
    })
  }

  const shareId = shareRow.id
  const slug = shareRow.slug

  await syncChatShareFiles(
    shareId,
    chat.id,
    userId,
    body.data.showFiles,
  )

  await db.update(schema.chats)
    .set({ shared: true })
    .where(eq(schema.chats.id, chat.id))

  const siteUrl = resolveRequestPublicOrigin(event)

  return {
    slug,
    url: `${siteUrl}/shared/${slug}`,
    expiresAt,
    indexable,
    showFiles: body.data.showFiles,
    showMetadata: body.data.showMetadata,
    showAuthorAvatar: body.data.showAuthorAvatar,
    allowBranch: body.data.allowBranch,
  }
})
