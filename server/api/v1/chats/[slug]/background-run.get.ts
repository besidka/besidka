import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { findVisibleBackgroundRun } from '~~/server/utils/chats/background/runs'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * GET /chats/:slug/background-run
 *
 * The background part of the last reply (BES-418), which the open page polls
 * while it is active. `run` is null when the chat never had one.
 */
export default defineEventHandler(async (event) => {
  const params = z.object({
    slug: z.ulid(),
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
  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId: parseInt(session.user.id),
      RAW: isInReachableSpace,
    },
    columns: { id: true },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  return { run: await findVisibleBackgroundRun(db, chat.id) }
})
