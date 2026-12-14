import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  shipVoiceInputLanguageTotals,
} from '~~/server/utils/voice-input/language-stats'

const VOICE_INPUT_LANGUAGE_SWEEP_CRON = '0 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunVoiceInputLanguageSweepJobInput {
  controller: ScheduledControllerLike
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  shipTotals?: typeof shipVoiceInputLanguageTotals
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('cloudflare:scheduled', async ({ controller }) => {
    if (controller.cron !== VOICE_INPUT_LANGUAGE_SWEEP_CRON) {
      return
    }

    await runVoiceInputLanguageSweepJob({
      controller: {
        cron: controller.cron,
        scheduledTime: controller.scheduledTime,
      },
    })
  })
})

/**
 * Ships the daily voice input language totals of finished UTC days to
 * Axiom on the hourly cron (`server/utils/voice-input/language-stats.ts`).
 * The job's own line holds only the days and the number of events.
 */
export async function runVoiceInputLanguageSweepJob(
  input: RunVoiceInputLanguageSweepJobInput,
): Promise<void> {
  const createLogger = input.createLogger || createRequestLogger
  const shipTotals = input.shipTotals || shipVoiceInputLanguageTotals
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/voice-input-language-sweep',
    requestId: `voice-input-language-sweep-${input.controller.scheduledTime}`,
  })
  let status = 200

  try {
    const result = await shipTotals({
      now: new Date(input.controller.scheduledTime),
    })

    logger.set({
      attributes: {
        voiceInputLanguageSweep: {
          cron: input.controller.cron,
          days: result.days.length,
          events: result.events,
        },
      },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        voiceInputLanguageSweep: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, input.shipWideEvent)
}
