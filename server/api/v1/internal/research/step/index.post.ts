import { createError, createRequestLogger } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import {
  RESEARCH_ADVANCE_STEP,
  RESEARCH_PROTOCOL_VERSION,
  RESEARCH_STEP_ROUTE,
} from '#shared/utils/research-workflow-protocol'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'
import {
  executeCustomResearchStep,
} from '~~/server/utils/research/custom/execute'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  createKeepAliveResponseStream,
} from '~~/server/utils/research/custom/keep-alive'
import {
  isResearchStepTokenValid,
} from '~~/server/utils/research/custom/token'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { readResearchRuntime } from '~~/server/utils/research/runtime'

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
 * One step of a custom research run, called only by the `besidka-research`
 * Worker. The token of the job is the whole authorization, and it works only
 * while the job is active. Every refusal is the same 404. A long step writes
 * its own log event, because the one of the request is sent before it ends.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    return notFound()
  }

  const { jobId, step, token } = body.data
  const db = useDb()
  const row = await db.query.researchJobs.findFirst({
    where: { id: jobId, status: { in: ACTIVE_RESEARCH_JOB_STATUSES } },
  })

  if (
    !row
    || !isCustomResearchJob(row)
    || !await isResearchStepTokenValid(token, row.stepTokenHash)
  ) {
    return notFound()
  }

  const context = {
    userId: row.userId,
    jobId: row.id,
    operation: 'research-step',
    research: { phase: step, jobId: row.id },
  }

  logger.set(context)

  const input = { db, row, step, ...readResearchRuntime(event) }

  if (step === RESEARCH_ADVANCE_STEP) {
    return await executeCustomResearchStep({ ...input, logger })
  }

  const stepLogger = createRequestLogger({
    method: 'POST',
    path: RESEARCH_STEP_ROUTE,
    requestId: `research-${row.id}-${step}`,
  })

  stepLogger.set(context)

  const stream = createKeepAliveResponseStream({
    waitUntil: input.waitUntil,
    run: async (signal) => {
      let status = 200
      let state: string = 'failed'

      try {
        const result = await executeCustomResearchStep({
          ...input,
          signal,
          logger: stepLogger,
        })

        state = result.state
      } catch (exception) {
        status = 500
        stepLogger.set({
          attributes: { research: { error: exceptionMessage(exception) } },
        })
      }

      stepLogger.set({ research: { status: state } })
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
