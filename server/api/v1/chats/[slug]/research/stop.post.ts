import { createError } from 'evlog'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { defineEventHandler } from 'nuxt/server'
import * as schema from '~~/server/db/schema'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import { ACTIVE_RESEARCH_JOB_STATUSES } from '~~/server/utils/research/job-claim'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * Asks a custom run for its report now, from what it has found so far. A
 * hosted agent cannot do that, so its job can only be canceled.
 */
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
    where: { slug: params.data.slug, userId, RAW: isInReachableSpace },
    columns: { id: true },
  })
  const job = chat
    ? await db.query.researchJobs.findFirst({
      where: { chatId: chat.id, userId },
      orderBy: { id: 'desc' },
    })
    : undefined

  if (!chat || !job || !isCustomResearchJob(job)) {
    throw createError({
      message: 'No custom research found for this chat.',
      status: 404,
    })
  }

  logger.set({
    userId,
    chatId: chat.id,
    jobId: job.id,
    operation: 'research-stop',
  })

  await db
    .update(schema.researchJobs)
    .set({ stopRequestedAt: new Date() })
    .where(and(
      eq(schema.researchJobs.id, job.id),
      isNull(schema.researchJobs.stopRequestedAt),
      inArray(schema.researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))

  const refreshed = await db.query.researchJobs.findFirst({
    where: { id: job.id },
  })

  return { job: toResearchJobView(refreshed ?? job) }
})
