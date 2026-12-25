import { createError, createRequestLogger } from 'evlog'
import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { MAX_PUSH_ENDPOINT_LENGTH } from '~~/server/utils/push'
import { takePushNotices } from '~~/server/utils/push-notices'
import type { PushNotice } from '~~/server/utils/push-notices'
import { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

interface WaitUntilCtx {
  cloudflare?: {
    context?: { waitUntil?: (promise: Promise<unknown>) => void }
  }
}

/**
 * POST /push/presence
 *
 * A subscribed device reports that Besidka is on its screen right now, so a
 * "response ready" push is not sent to it, and gets the notices held back for
 * it. Repeated every PUSH_PRESENCE_INTERVAL_MS while the page is visible, and
 * left out of the request logs for that reason (`evlog.exclude` in
 * nuxt.config.ts). A database error is therefore logged here.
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

  const db = useDb()
  const userId = parseInt(session.user.id)

  let notices: PushNotice[] = []

  try {
    const [subscription] = await db.update(schema.pushSubscriptions)
      .set({ lastSeenAt: new Date() })
      .where(and(
        eq(schema.pushSubscriptions.endpoint, body.data.endpoint),
        eq(schema.pushSubscriptions.userId, userId),
      ))
      .returning({ id: schema.pushSubscriptions.id })

    if (subscription) {
      notices = await takePushNotices(db, userId, subscription.id)
    }
  } catch (exception) {
    const cfCtx = (event.context as WaitUntilCtx).cloudflare?.context
    const waitUntil = cfCtx?.waitUntil?.bind(cfCtx)
    const logger = createRequestLogger({
      method: 'POST',
      path: '/api/v1/push/presence',
      waitUntil,
    })

    logger.set({
      push: { operation: 'presence', userId },
      attributes: { push: { error: exceptionMessage(exception) } },
    })

    const wideEvent = logger.emit({
      message: 'Push presence report failed',
      status: 500,
    })

    if (wideEvent && waitUntil) {
      waitUntil(shipWideEventToAxiom(wideEvent))
    }

    throw createError({
      message: 'The presence report was not saved',
      status: 500,
      why: 'The database did not accept it',
    })
  }

  return { notices }
})
