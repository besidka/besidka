import type {
  ResearchJobStatus,
  ResearchTraceEntry,
} from '#shared/types/research.d'
import { createError } from 'evlog'
import type * as schema from '~~/server/db/schema'
import { finalizeResearchJob } from '~~/server/utils/research/finalize'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { settleCustomResearch } from '~~/server/utils/research/custom/settle'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { defineEventHandler } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { readResearchRuntime } from '~~/server/utils/research/runtime'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)
  const db = useDb()
  const chat = await db.query.chats.findFirst({
    where: {
      slug: params.data.slug,
      userId,
      RAW: isInReachableSpace,
    },
    columns: { id: true, slug: true },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  const job = await db.query.researchJobs.findFirst({
    where: { chatId: chat.id },
    orderBy: { id: 'desc' },
  })

  if (!job || job.userId !== userId) {
    throw createError({
      message: 'No research job found for this chat.',
      status: 404,
    })
  }

  logger.set({
    userId,
    chatId: chat.id,
    jobId: job.id,
    operation: 'research-status',
  })

  if (isTerminalResearchStatus(job.status)) {
    return await buildResearchStatusResponse(db, job)
  }

  if (isCustomResearchJob(job)) {
    return await buildCustomResearchStatusResponse(event, db, job, logger)
  }

  let currentStep: ResearchTraceEntry | undefined

  try {
    const finalizeResult = await finalizeResearchJob({
      db,
      job,
      logger,
      ...readResearchRuntime(event),
    })

    currentStep = finalizeResult.currentStep
  } catch (exception) {
    logger.set({
      research: {
        phase: 'finalize',
        jobId: job.id,
      },
      attributes: {
        research: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  const refreshedJob = await db.query.researchJobs.findFirst({
    where: { id: job.id },
  })
  const targetJob = refreshedJob ?? job
  const response = await buildResearchStatusResponse(db, targetJob)

  if (!isTerminalResearchStatus(targetJob.status) && currentStep) {
    return { ...response, currentStep }
  }

  return response
})

/**
 * The background Worker ends a custom run by itself, so the page only reads.
 * It ends the run here only when that Worker is gone.
 */
async function buildCustomResearchStatusResponse(
  event: RequestEvent,
  db: ReturnType<typeof useDb>,
  job: typeof schema.researchJobs.$inferSelect,
  logger: LoggerLike,
) {
  const outcome = await settleCustomResearch({
    db,
    row: job,
    logger,
    ...readResearchRuntime(event),
  })

  if (outcome !== 'still-running') {
    const settledJob = await db.query.researchJobs.findFirst({
      where: { id: job.id },
    })

    return await buildResearchStatusResponse(db, settledJob ?? job)
  }

  const { currentStep, progress, recentSteps }
    = await readCustomResearchLiveView(db, job)

  return {
    job: toResearchJobView({ ...job, progress }),
    ...(currentStep ? { currentStep } : {}),
    recentSteps,
  }
}

function isTerminalResearchStatus(status: ResearchJobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

async function buildResearchStatusResponse(
  db: ReturnType<typeof useDb>,
  job: typeof schema.researchJobs.$inferSelect,
) {
  const jobView = toResearchJobView(job)

  if (job.status !== 'completed' || !job.resultMessageId) {
    return { job: jobView }
  }

  const message = await db.query.messages.findFirst({
    where: { publicId: job.resultMessageId },
    columns: {
      id: true,
      publicId: true,
      role: true,
      parts: true,
      tools: true,
      reasoning: true,
      createdAt: true,
      usage: true,
    },
  })

  if (!message) {
    return { job: jobView }
  }

  return {
    job: jobView,
    message: {
      ...message,
      id: message.publicId ?? message.id,
    },
  }
}
