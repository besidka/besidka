import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { and, isNull, lt, or } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

export const PUSH_SUBSCRIPTION_TTL_DAYS = 60

const PUSH_SUBSCRIPTION_SWEEP_CRON = '0 * * * *'
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000
const PUSH_NOTICE_MAX_AGE_MS = 60 * 1000

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunPushSubscriptionSweepJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== PUSH_SUBSCRIPTION_SWEEP_CRON) {
      return
    }

    await runPushSubscriptionSweepJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Deletes subscriptions that nobody opened for 60 days, and the held notices
 * that a stopped Worker never took back (server/utils/push-notices.ts).
 */
export async function runPushSubscriptionSweepJob(
  input: RunPushSubscriptionSweepJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/push-subscription-sweep',
    requestId: `push-subscription-sweep-${input.controller.scheduledTime}`,
  })
  const cutoff = new Date(
    input.controller.scheduledTime
    - PUSH_SUBSCRIPTION_TTL_DAYS * MILLISECONDS_PER_DAY,
  )
  let status = 200

  logger.set({
    attributes: {
      pushSweep: {
        cron: input.controller.cron,
        scheduledTime: new Date(input.controller.scheduledTime).toISOString(),
        cutoff: cutoff.toISOString(),
      },
    },
  })

  try {
    const db = input.db || useDb()
    const deletedRows = await db.delete(schema.pushSubscriptions)
      .where(or(
        lt(schema.pushSubscriptions.lastSeenAt, cutoff),
        and(
          isNull(schema.pushSubscriptions.lastSeenAt),
          lt(schema.pushSubscriptions.createdAt, cutoff),
        ),
      ))
      .returning({ id: schema.pushSubscriptions.id })

    const deletedNotices = await db.delete(schema.pushNotices)
      .where(lt(
        schema.pushNotices.createdAt,
        new Date(input.controller.scheduledTime - PUSH_NOTICE_MAX_AGE_MS),
      ))
      .returning({ id: schema.pushNotices.id })

    logger.set({
      attributes: {
        pushSweep: {
          deleted: deletedRows.length,
          deletedNotices: deletedNotices.length,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        pushSweep: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
