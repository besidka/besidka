import { createError } from 'evlog'
import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { getHostedResearchProviderId } from '~~/server/utils/research/hosted-provider'
import { releaseCustomResearch } from '~~/server/utils/research/custom/end'
import { isCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  readCustomResearchLiveView,
} from '~~/server/utils/research/custom/live-view'
import { getResearchAdapter } from '~~/server/utils/research/adapters'
import { mockResearchAdapter } from '~~/server/utils/research/adapters/mock'
import { describeResearchAdapterException } from '~~/server/utils/research/adapter-error'
import { getDecryptedProviderKey } from '~~/server/utils/research/keys'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { defineEventHandler } from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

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
    },
    columns: { id: true },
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
    operation: 'research-cancel',
  })

  if (job.status !== 'pending' && job.status !== 'running') {
    return { job: toResearchJobView(job) }
  }

  const runtimeConfig = useRuntimeConfig()
  const providerId = getHostedResearchProviderId(job)

  if (providerId && job.providerJobId) {
    const apiKey = await getDecryptedProviderKey(userId, providerId)

    if (apiKey) {
      const useMockAdapter = runtimeConfig.researchMockEnabled
        && job.providerJobId.startsWith('mock_')
      const adapter = useMockAdapter
        ? mockResearchAdapter
        : getResearchAdapter(providerId)

      try {
        await adapter.cancel(job.providerJobId, apiKey)
      } catch (exception) {
        const exceptionDetails = describeResearchAdapterException(exception)

        logger.set({
          research: {
            phase: 'cancel',
            jobId: job.id,
            errorStatus: exceptionDetails.status,
          },
          attributes: {
            research: {
              error: exceptionDetails.message,
            },
          },
        })
      }
    }
  }

  const spent = isCustomResearchJob(job)
    ? { progress: (await readCustomResearchLiveView(db, job)).progress }
    : {}
  const updated = await db.update(schema.researchJobs)
    .set({ ...spent, status: 'cancelled', completedAt: new Date() })
    .where(and(
      eq(schema.researchJobs.id, job.id),
      inArray(schema.researchJobs.status, ['pending', 'running']),
    ))
    .returning()
    .get()

  if (!updated) {
    const refetched = await db.query.researchJobs.findFirst({
      where: { id: job.id },
    })

    return { job: toResearchJobView(refetched ?? job) }
  }

  if (isCustomResearchJob(updated)) {
    await releaseCustomResearch(updated, logger)
  }

  return { job: toResearchJobView(updated) }
})
