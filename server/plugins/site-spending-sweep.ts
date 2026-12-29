import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { createRequestLogger } from 'evlog'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { bookExpiredReservations } from '~~/server/utils/site/spending'

const SITE_SPENDING_SWEEP_CRON = '0 * * * *'

interface RunSiteSpendingSweepInput {
  controller: { cron: string, scheduledTime: number }
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== SITE_SPENDING_SWEEP_CRON) {
      return
    }

    await runSiteSpendingSweep({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Ends the reservations of free requests that nobody ended, for example after
 * a crash (BES-802). It has no feature flag on purpose: an amount that stays
 * reserved would hold back a part of the limits for everybody.
 */
export async function runSiteSpendingSweep(
  input: RunSiteSpendingSweepInput,
): Promise<void> {
  const logger = (input.createLogger ?? createRequestLogger)({
    method: 'CRON',
    path: '/internal/jobs/site-spending-sweep',
    requestId: `site-spending-sweep-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const booked = await bookExpiredReservations(
      input.db ?? useDb(),
      new Date(input.controller.scheduledTime),
    )

    logger.set({
      attributes: {
        siteSpendingSweep: { cron: input.controller.cron, booked },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: { siteSpendingSweep: { error: exceptionMessage(exception) } },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
