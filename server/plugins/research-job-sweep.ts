import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import type { VapidKeys } from '~~/server/utils/push'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import type { sweepResearchJobs } from '~~/server/utils/research/sweep'

const ERROR_STACK_MAX_LENGTH = 2000
const RESEARCH_SWEEP_CRON = '*/5 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface ResearchSweepConfig {
  researchSweepEnabled: boolean
  researchSweepBatchSize: number
  researchSweepMaxRuntimeMs: number
}

interface RunResearchJobSweepJobInput {
  controller: ScheduledControllerLike
  config: ResearchSweepConfig
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  runSweep?: typeof sweepResearchJobs
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook(
    'cloudflare:scheduled',
    async ({ controller, context }) => {
      if (controller.cron !== RESEARCH_SWEEP_CRON) {
        return
      }

      const runtimeConfig = useRuntimeConfig()

      await runResearchJobSweepJob({
        controller: {
          cron: controller.cron,
          scheduledTime: controller.scheduledTime,
        },
        config: {
          researchSweepEnabled: runtimeConfig.researchSweepEnabled,
          researchSweepBatchSize: runtimeConfig.researchSweepBatchSize,
          researchSweepMaxRuntimeMs: runtimeConfig.researchSweepMaxRuntimeMs,
        },
        vapid: {
          subject: buildVapidSubject(runtimeConfig.vapidSubject),
          publicKey: runtimeConfig.public.vapidPublicKey || undefined,
          privateKey: runtimeConfig.vapidPrivateKey || undefined,
        },
        waitUntil: context.waitUntil.bind(context),
      })
    },
  )
})

export async function runResearchJobSweepJob(
  input: RunResearchJobSweepJobInput,
): Promise<void> {
  if (!input.config.researchSweepEnabled) {
    return
  }

  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/research-job-sweep',
    requestId: `research-job-sweep-${input.controller.scheduledTime}`,
  })
  const scheduledTime = new Date(input.controller.scheduledTime).toISOString()
  let status = 200

  logger.set({
    attributes: {
      researchSweepJob: {
        job: 'research-job-sweep',
        cron: input.controller.cron,
        scheduledTime,
        batchSize: input.config.researchSweepBatchSize,
        maxRuntimeMs: input.config.researchSweepMaxRuntimeMs,
      },
    },
  })

  try {
    const runSweep = input.runSweep || await loadResearchJobSweep()
    const result = await runSweep({
      batchSize: input.config.researchSweepBatchSize,
      maxRuntimeMs: input.config.researchSweepMaxRuntimeMs,
      vapid: input.vapid,
      waitUntil: input.waitUntil,
      logger,
    })

    logger.set({
      attributes: {
        researchSweepResult: {
          selectedCount: result.selectedCount,
          finalizedCount: result.finalizedCount,
          stillRunningCount: result.stillRunningCount,
          failedCount: result.failedCount,
          erroredCount: result.erroredCount,
          evidenceDeletedCount: result.evidenceDeletedCount,
          runtimeMs: result.runtimeMs,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        researchSweepError: {
          phase: 'sweep-run',
          message: exceptionMessage(exception),
          stack: getSafeErrorStack(exception),
        },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}

function getSafeErrorStack(exception: unknown): string | undefined {
  if (!(exception instanceof Error) || !exception.stack) {
    return undefined
  }

  return exception.stack.slice(0, ERROR_STACK_MAX_LENGTH)
}

async function loadResearchJobSweep(): Promise<typeof sweepResearchJobs> {
  const sweepModule = await import('~~/server/utils/research/sweep')

  return sweepModule.sweepResearchJobs
}
