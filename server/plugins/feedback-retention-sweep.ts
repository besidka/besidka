import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'

const FEEDBACK_RETENTION_SWEEP_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunFeedbackRetentionSweepJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== FEEDBACK_RETENTION_SWEEP_CRON) {
      return
    }

    await runFeedbackRetentionSweepJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Enforces the retention of feedback and its screenshots on the hourly
 * cron. No feature flag on purpose: the retention promise holds whether or
 * not the form is on.
 */
export async function runFeedbackRetentionSweepJob(
  input: RunFeedbackRetentionSweepJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/feedback-retention-sweep',
    requestId: `feedback-retention-sweep-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const { sweepFeedbackRetention } = await import(
      '~~/server/utils/feedback/cleanup'
    )
    const result = await sweepFeedbackRetention({
      db: input.db || useDb(),
      now: new Date(input.controller.scheduledTime),
    })

    logger.set({
      attributes: {
        feedbackRetentionSweep: { cron: input.controller.cron, ...result },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        feedbackRetentionSweep: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
