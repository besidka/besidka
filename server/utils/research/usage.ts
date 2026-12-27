import type { LanguageModelUsage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ResearchUsage } from '#shared/types/research.d'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import {
  addResearchCostEstimateToUsage,
  buildMessageUsage,
} from '~~/server/utils/ai/message-usage'
import { recordKeyUsage } from '~~/server/utils/keys/usage'
import { getHostedResearchProviderId } from '~~/server/utils/research/hosted-provider'
import type { ResearchKeyJob } from '~~/server/utils/research/key-owners'
import { researchKeyScope } from '~~/server/utils/research/key-owners'

/**
 * What a run of the built-in deep research has used. The provider bills a run
 * that failed or was canceled too, so each ending is counted.
 */

type DbClient = ReturnType<typeof useDb>

export type ResearchUsageJob = ResearchKeyJob & Pick<
  ResearchJobRow,
  'engine' | 'modelId' | 'provider' | 'providerJobId'
>

/**
 * A run reports flat totals only. Without any it stays undefined, and
 * `buildMessageUsage()` then leaves the usage out.
 */
function toLanguageModelUsage(usage?: ResearchUsage): LanguageModelUsage {
  return {
    inputTokens: usage?.inputTokens,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: usage?.outputTokens,
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
    totalTokens: usage?.totalTokens,
  }
}

export function buildResearchMessageUsage(
  job: Pick<ResearchJobRow, 'engine' | 'modelId' | 'provider'>,
  usage?: ResearchUsage,
): MessageUsage | undefined {
  const providerId = getHostedResearchProviderId(job)

  return providerId
    ? addResearchCostEstimateToUsage(
      buildMessageUsage(toLanguageModelUsage(usage), job.modelId, providerId),
      job.modelId,
    )
    : undefined
}

export function readUsageCostUsd(usage?: MessageUsage): number | undefined {
  const { inputCost, outputCost, totalCost } = usage ?? {}

  if (totalCost !== undefined) {
    return totalCost
  }

  return inputCost === undefined && outputCost === undefined
    ? undefined
    : (inputCost ?? 0) + (outputCost ?? 0)
}

/** The mock for tests asks no provider. */
export function isMockResearchJob(providerJobId: string): boolean {
  return useRuntimeConfig().researchMockEnabled === true
    && providerJobId.startsWith('mock_')
}

/**
 * Call it once, by whoever ended the job. A provider that does not say how
 * much a stopped run has used leaves a request without a known price. A
 * custom run counts its own steps.
 */
export async function recordResearchUsage(
  db: DbClient,
  job: ResearchUsageJob,
  usage?: ResearchUsage,
): Promise<void> {
  const providerId = getHostedResearchProviderId(job)

  if (
    !providerId
    || !job.providerJobId
    || isMockResearchJob(job.providerJobId)
  ) {
    return
  }

  const messageUsage = buildResearchMessageUsage(job, usage)

  await recordKeyUsage({
    scope: researchKeyScope(job),
    provider: providerId,
    ownerType: job.keyOwners?.[providerId],
    model: job.modelId,
    cost: readUsageCostUsd(messageUsage) ?? null,
    inputTokens: messageUsage?.inputTokens,
    outputTokens: messageUsage?.outputTokens,
    isEstimated: messageUsage?.costEstimated === true,
  }, db)
}
