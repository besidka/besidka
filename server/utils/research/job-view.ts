import type { ResearchJobView } from '#shared/types/research.d'
import { toCustomResearchJobView } from '~~/server/utils/research/custom/job'
import type * as schema from '~~/server/db/schema'

export function toResearchJobView(
  job: typeof schema.researchJobs.$inferSelect,
): ResearchJobView {
  const custom = toCustomResearchJobView(job)

  return {
    publicId: job.id,
    status: job.status,
    provider: job.provider,
    level: job.level,
    modelId: job.modelId,
    startedAt: job.startedAt ? job.startedAt.getTime() : null,
    error: job.error,
    resultMessageId: job.resultMessageId,
    userMessageId: job.userMessageId,
    answers: job.answers ?? null,
    ...(custom ? { custom } : {}),
  }
}
