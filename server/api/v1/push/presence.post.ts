import { createError } from 'evlog'
import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import {
  defineEventHandler,
  readValidatedBody,
  setResponseStatus,
} from 'nuxt/server'
import { MAX_PUSH_ENDPOINT_LENGTH } from '~~/server/utils/push'

/**
 * POST /push/presence
 *
 * A subscribed device reports that Besidka is on its screen right now, so a
 * "response ready" push is not sent to it. Repeated every
 * PUSH_PRESENCE_INTERVAL_MS while the page is visible, and left out of the
 * request logs for that reason (`evlog.exclude` in nuxt.config.ts).
 */
export default defineEventHandler(async (event) => {
  assertNotCrossSiteRequest(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const body = await readValidatedBody(event, z.object({
    endpoint: z.string().url().max(MAX_PUSH_ENDPOINT_LENGTH),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid push presence body',
      status: 400,
      why: body.error.message,
    })
  }

  await useDb().update(schema.pushSubscriptions)
    .set({ lastSeenAt: new Date() })
    .where(and(
      eq(schema.pushSubscriptions.endpoint, body.data.endpoint),
      eq(schema.pushSubscriptions.userId, parseInt(session.user.id)),
    ))

  setResponseStatus(event, 204)

  return null
})
