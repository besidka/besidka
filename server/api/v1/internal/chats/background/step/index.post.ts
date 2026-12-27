import { createError, createRequestLogger } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  ACTIVE_BACKGROUND_RUN_STATUSES,
  BACKGROUND_TASKS_FEATURE_KEY,
} from '#shared/utils/background-tasks'
import {
  CHAT_BACKGROUND_STEP_ROUTE,
  RESEARCH_ADVANCE_STEP,
  RESEARCH_PROTOCOL_VERSION,
} from '#shared/utils/research-workflow-protocol'
import { advanceBackgroundRun } from '~~/server/utils/chats/background/advance'
import { readPlatformContext } from '~~/server/utils/chats/background/start'
import { executeBackgroundStep } from '~~/server/utils/chats/background/step'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  createKeepAliveResponseStream,
} from '~~/server/utils/research/custom/keep-alive'
import {
  isResearchStepTokenValid,
} from '~~/server/utils/research/custom/token'
import { readResearchRuntime } from '~~/server/utils/research/runtime'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

const bodySchema = z.object({
  version: z.literal(RESEARCH_PROTOCOL_VERSION),
  jobId: z.string().min(1).max(64),
  token: z.string().regex(/^[0-9a-f]{64}$/),
  step: z.string().min(1).max(64),
})

function notFound(): never {
  throw createError({ message: 'Not found', status: 404 })
}

/**
 * One step of a chat reply that goes on without its page (BES-418), called
 * only by the `besidka-research` Worker. The token of the run is the whole
 * authorization, and it works only while the run is active. Every refusal is
 * the same 404. A round runs for the user who owns the run, whose id comes
 * from the stored row and never from the request. When the flag cannot be
 * read, the call fails and the Worker asks again, so a short database error
 * does not look like a switched off feature.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    return notFound()
  }

  const { jobId, step, token } = body.data
  const db = useDb()
  const run = await db.query.chatBackgroundRuns.findFirst({
    where: {
      id: jobId,
      status: { in: [...ACTIVE_BACKGROUND_RUN_STATUSES] },
    },
  })

  if (!run || !await isResearchStepTokenValid(token, run.stepTokenHash)) {
    return notFound()
  }

  const context = {
    userId: run.userId,
    chatId: run.chatId,
    operation: 'chat-background-step',
    attributes: { chatBackground: { runId: run.id, step } },
  }

  logger.set(context)

  const runtime = readResearchRuntime(event)

  if (step === RESEARCH_ADVANCE_STEP) {
    event.context.authSession = {
      user: { id: String(run.userId) },
    } as unknown as typeof event.context.authSession

    const chat = await db.query.chats.findFirst({
      where: { id: run.chatId, userId: run.userId },
      columns: { organizationId: true },
    })
    const feature = await evaluateFeatureForEvent(
      event,
      BACKGROUND_TASKS_FEATURE_KEY,
      chat?.organizationId ?? null,
      { recordExposure: false },
    )

    return await advanceBackgroundRun({
      db,
      run,
      isFeatureActive: feature.active,
      runtime,
      logger,
    })
  }

  const stepLogger = createRequestLogger({
    method: 'POST',
    path: CHAT_BACKGROUND_STEP_ROUTE,
    requestId: `chat-background-${run.id}-${step}`,
  })

  stepLogger.set(context)

  const stream = createKeepAliveResponseStream({
    waitUntil: runtime.waitUntil,
    run: async (signal) => {
      let status = 200
      let state: string = 'failed'

      try {
        state = await executeBackgroundStep({
          db,
          run,
          step,
          localFetch: useNitroApp().localFetch as never,
          platform: readPlatformContext(event),
          runtime,
          signal,
          logger: stepLogger,
        })
      } catch (exception) {
        status = 500
        stepLogger.set({
          attributes: { chatBackground: exceptionSummary(exception) },
        })
      }

      stepLogger.set({ attributes: { chatBackground: { state } } })
      await emitScheduledJobEvent(stepLogger, status)

      return { state }
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  })
})
