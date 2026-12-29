import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type {
  countColorThemes,
} from '~~/server/utils/analytics/color-theme-stats'

const COLOR_THEME_STATS_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunColorThemeStatsJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
  runCount?: typeof countColorThemes
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== COLOR_THEME_STATS_CRON) {
      return
    }

    await runColorThemeStatsJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Ships an hourly snapshot of how many people and organizations use each color
 * theme to Axiom, for the "Color themes" charts (BES-871,
 * docs/color-themes.md, section 5.8). Aggregate counts only: no user or
 * organization ids. `themes` is a JSON string so the `attributes` map field
 * stays flat. The count loads with `import()` so it stays out of Worker startup
 * (`docs/worker-startup.md`).
 */
export async function runColorThemeStatsJob(
  input: RunColorThemeStatsJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/color-theme-stats',
    requestId: `color-theme-stats-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const runCount = input.runCount || (
      await import('~~/server/utils/analytics/color-theme-stats')
    ).countColorThemes
    const { themes, ...totals } = await runCount(input.db || useDb())

    logger.set({
      attributes: {
        colorThemeStats: {
          cron: input.controller.cron,
          themes: JSON.stringify(themes),
          ...totals,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        colorThemeStats: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
