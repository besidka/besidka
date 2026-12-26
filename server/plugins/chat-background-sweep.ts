import type { ResearchRuntime } from '~~/server/utils/research/runtime'
import { createRequestLogger } from 'evlog'
import type { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { sweepBackgroundRuns } from '~~/server/utils/chats/background/sweep'
import { readResearchRuntime } from '~~/server/utils/research/runtime'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const CHAT_BACKGROUND_SWEEP_CRON = '*/5 * * * *'

interface ScheduledControllerLike {
  cron: string
  scheduledTime: number
}

interface RunChatBackgroundSweepJobInput {
  controller: ScheduledControllerLike
  runtime: ResearchRuntime
  createLogger?: typeof createRequestLogger
  shipWideEvent?: typeof shipWideEventToAxiom
  db?: ReturnType<typeof useDb>
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook(
    'cloudflare:scheduled',
    async ({ controller, context }) => {
      if (controller.cron !== CHAT_BACKGROUND_SWEEP_CRON) {
        return
      }

      await runChatBackgroundSweepJob({
        controller: {
          cron: controller.cron,
          scheduledTime: controller.scheduledTime,
        },
        runtime: readResearchRuntime({
          context: { cloudflare: { context } },
        } as unknown as Parameters<typeof readResearchRuntime>[0]),
      })
    },
  )
})

/**
 * Settles background parts of chat replies that nobody drives any more. It
 * has no flag on purpose: a run that hangs blocks its chat for new messages.
 */
export async function runChatBackgroundSweepJob(
  input: RunChatBackgroundSweepJobInput,
): Promise<void> {
  const { controller, runtime, shipWideEvent } = input
  const createLogger = input.createLogger || createRequestLogger
  const logger = createLogger({
    method: 'CRON',
    path: '/internal/jobs/chat-background-sweep',
    requestId: `chat-background-sweep-${controller.scheduledTime}`,
  })
  let status = 200

  try {
    const result = await sweepBackgroundRuns({
      db: input.db || useDb(),
      runtime,
      now: controller.scheduledTime,
    })

    logger.set({
      attributes: { chatBackgroundSweep: { cron: controller.cron, ...result } },
    })
  } catch (exception) {
    status = 500
    logger.set({
      attributes: {
        chatBackgroundSweep: { error: exceptionMessage(exception) },
      },
    })
  }

  await emitScheduledJobEvent(logger, status, shipWideEvent)
}
