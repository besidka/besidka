import { createRequestLogger } from 'evlog'
import {
  cachedStats,
  LANDING_STATS_CACHE_NAME,
} from '~~/server/utils/landing/stats'
import {
  loadGithubStars,
  readGithubRefusal,
} from '~~/server/utils/landing/github-stars'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

const REFRESH_UTC_HOUR = 3
const LANDING_CACHE_REFRESH_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== LANDING_CACHE_REFRESH_CRON) {
      return
    }

    await runLandingCacheRefreshJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

interface RunLandingCacheRefreshJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
}

export async function runLandingCacheRefreshJob(
  input: RunLandingCacheRefreshJobInput,
): Promise<void> {
  const utcHour = new Date(input.controller.scheduledTime).getUTCHours()

  if (utcHour !== REFRESH_UTC_HOUR) {
    return
  }

  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/landing-cache-refresh',
    requestId: `landing-cache-refresh-${input.controller.scheduledTime}`,
  })
  const scheduledTime = new Date(input.controller.scheduledTime).toISOString()

  logger.set({
    attributes: {
      landingCacheRefreshJob: {
        job: 'landing-cache-refresh',
        cron: input.controller.cron,
        scheduledTime,
      },
    },
  })

  // Invalidate the cached stats so the next call fetches fresh data rather than
  // serving the stale SWR value from the previous warm cycle. The stars stay:
  // GitHub may refuse the new fetch, and the cache renews them every hour.
  // Key format: {group}:{name}:{getKey()}.json — accessed via the 'cache' mount
  const cache = useStorage('cache')

  await Promise.allSettled([
    cache.removeItem(
      `landing:${LANDING_STATS_CACHE_NAME}:global.json`,
    ),
  ])

  const [statsResult, githubStarsResult] = await Promise.allSettled([
    cachedStats(undefined),
    loadGithubStars('besidka/besidka'),
  ])

  logger.set({
    attributes: {
      stats: statsResult.status === 'fulfilled'
        ? {
          updatedAt: statsResult.value.updatedAt,
          files: statsResult.value.files,
          uploadedFiles: statsResult.value.uploadedFiles,
          generatedImages: statsResult.value.generatedImages,
        }
        : { error: exceptionMessage(statsResult.reason) },
      githubStars: githubStarsResult.status === 'fulfilled'
        ? {
          updatedAt: githubStarsResult.value.updatedAt,
          refusal: githubStarsResult.value.refusal,
        }
        : {
          error: exceptionMessage(githubStarsResult.reason),
          refusal: readGithubRefusal(githubStarsResult.reason),
        },
    },
  })

  const status = statsResult.status === 'fulfilled'
    && githubStarsResult.status === 'fulfilled'
    ? 200
    : 500

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
