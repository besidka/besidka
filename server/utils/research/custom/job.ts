import type { SupportedProviderId } from '#shared/types/providers.d'
import type { CustomResearchJobView } from '#shared/types/research-custom.d'
import type { CustomResearchJob } from '~~/server/utils/research/custom/types.d'
import type * as schema from '~~/server/db/schema'

export type ResearchJobRow = typeof schema.researchJobs.$inferSelect

export function isCustomResearchJob(
  job: Pick<ResearchJobRow, 'engine'>,
): boolean {
  return job.engine === 'custom'
}

/** `null` for a job of another engine and for one that never started. */
export function toCustomResearchJob(
  row: ResearchJobRow,
): CustomResearchJob | null {
  const { budget, gatewayId, searchProvider, startedAt } = row

  if (!isCustomResearchJob(row) || !budget || !searchProvider || !startedAt) {
    return null
  }

  return {
    id: row.id,
    userId: row.userId,
    organizationId: row.organizationId,
    keyOwners: row.keyOwners,
    selection: {
      providerId: gatewayId ? null : row.provider as SupportedProviderId,
      gatewayId,
      modelId: row.modelId,
    },
    searchProvider,
    budget,
    costCapUsd: row.costCapUsd,
    startedAt: startedAt.getTime(),
    stopRequested: row.stopRequestedAt !== null,
  }
}

export function toCustomResearchJobView(
  row: ResearchJobRow,
): CustomResearchJobView | undefined {
  const { budget, searchProvider } = row

  if (!isCustomResearchJob(row) || !budget || !searchProvider) {
    return undefined
  }

  return {
    gatewayId: row.gatewayId,
    searchProvider,
    preset: budget.preset,
    caps: budget.caps,
    costCapUsd: row.costCapUsd,
    progress: row.progress,
    isStopping: row.stopRequestedAt !== null,
  }
}
