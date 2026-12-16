import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type {
  countSavedKeysByProvider,
} from '~~/server/utils/analytics/key-provider-stats'

const KEY_PROVIDER_STATS_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunKeyProviderStatsJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
  runCount?: typeof countSavedKeysByProvider
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== KEY_PROVIDER_STATS_CRON) {
      return
    }

    await runKeyProviderStatsJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Ships an hourly snapshot of how many saved keys each provider has to
 * Axiom, for the "Saved keys by provider" chart (BES-634). Axiom keeps 30
 * days, so the per-save `attributes.keys` events cannot show the totals
 * users have now. Aggregate counts only: no user ids and no key data.
 * `providers` is a JSON string so the `attributes` map field stays flat.
 * The count loads with `import()` so it stays out of Worker startup
 * (`docs/worker-startup.md`).
 */
export async function runKeyProviderStatsJob(
  input: RunKeyProviderStatsJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/key-provider-stats',
    requestId: `key-provider-stats-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const runCount = input.runCount || (
      await import('~~/server/utils/analytics/key-provider-stats')
    ).countSavedKeysByProvider
    const result = await runCount(input.db || useDb())
    const total = result.providers.reduce((sum, row) => {
      return sum + row.keys
    }, 0)

    logger.set({
      attributes: {
        keyProviderStats: {
          cron: input.controller.cron,
          providers: JSON.stringify(result.providers),
          total,
          users: result.users,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        keyProviderStats: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
