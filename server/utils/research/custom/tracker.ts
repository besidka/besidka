import type { LanguageModelUsage } from 'ai'
import type { ResearchTraceEntry } from '#shared/types/research.d'
import type {
  CustomResearchJob,
  ResearchRunSignal,
  ResearchStepProgress,
} from '~~/server/utils/research/custom/types.d'
import {
  createEmptyResearchUsage,
  getKnownResearchCostUsd,
} from '~~/server/utils/research/custom/budget'
import { getResearchRequestCostUsd } from '~~/server/utils/research/custom/cost'

export interface ResearchTracker {
  recordRequest: (usage: LanguageModelUsage, providerMetadata: unknown) => void
  /** A request that broke off: its tokens are billed but never reported. */
  recordBrokenRequest: () => void
  recordSearch: (query: string, costUsd: number | null) => void
  recordPageRead: (title: string, costUsd: number | null) => void
  setSources: (count: number) => void
  addTrace: (entry: ResearchTraceEntry) => void
  getKnownCostUsd: () => number
  /** What the latest model request cost, or 0 when that is unknown. */
  getLastRequestCostUsd: () => number
  getProgress: () => ResearchStepProgress
  /**
   * Saves the progress now. Aborts the step when its job is over, so a
   * canceled run stops spending within one model request.
   */
  save: () => Promise<ResearchRunSignal>
}

/** Counts what one step uses and keeps its own row up to date. */
export function createResearchTracker(input: {
  job: Pick<CustomResearchJob, 'selection' | 'budget'>
  save: (progress: ResearchStepProgress) => Promise<ResearchRunSignal>
  abort: () => void
}): ResearchTracker {
  const progress: ResearchStepProgress = {
    usage: createEmptyResearchUsage(),
    sources: 0,
    trace: [],
  }
  const { usage } = progress
  let lastRequestCostUsd = 0

  function addCost(
    field: 'tokenCostUsd' | 'searchCostUsd',
    costUsd: number | null,
  ): void {
    if (costUsd === null) {
      usage.hasUnknownCost = true

      return
    }

    usage[field] += costUsd
  }

  return {
    recordRequest: (requestUsage, providerMetadata) => {
      usage.inputTokens += requestUsage.inputTokens ?? 0
      usage.outputTokens += requestUsage.outputTokens ?? 0
      usage.cachedInputTokens
        += requestUsage.inputTokenDetails?.cacheReadTokens ?? 0

      const costUsd = getResearchRequestCostUsd({
        selection: input.job.selection,
        usage: requestUsage,
        providerMetadata,
        pricePerMillion: input.job.budget.pricePerMillion,
      })

      lastRequestCostUsd = costUsd ?? 0
      addCost('tokenCostUsd', costUsd)
    },
    recordBrokenRequest: () => {
      usage.hasUnknownCost = true
    },
    recordSearch: (query, costUsd) => {
      usage.searchCalls += 1
      addCost('searchCostUsd', costUsd)
      progress.trace.push({ kind: 'search', text: query })
    },
    recordPageRead: (title, costUsd) => {
      usage.pageReads += 1
      addCost('searchCostUsd', costUsd)
      progress.trace.push({ kind: 'read', text: title })
    },
    setSources: (count) => {
      progress.sources = count
    },
    addTrace: (entry) => {
      progress.trace.push(entry)
    },
    getKnownCostUsd: () => getKnownResearchCostUsd(usage),
    getLastRequestCostUsd: () => lastRequestCostUsd,
    getProgress: () => progress,
    save: async () => {
      const signal = await input.save(progress)

      if (!signal.isActive) {
        input.abort()
      }

      return signal
    },
  }
}
