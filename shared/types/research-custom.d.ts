import type { GatewayId } from './gateways.d'

export type ResearchEngine = 'provider' | 'custom'

export type ResearchPreset = 'quick' | 'standard' | 'max'

export type ResearchSearchProvider = 'brave' | 'exa'

export type ResearchPhase
  = | 'planning'
    | 'researching'
    | 'writing'

export interface ResearchBudgetCaps {
  searchCalls: number
  /** Always 0 with Brave, which has no page reads. */
  pageReads: number
  sources: number
  segments: number
  /** At this age a run stops researching and writes the report. */
  wallClockMs: number
  /** At this age a run ends, whatever it is doing. */
  hardWallClockMs: number
}

export interface ResearchPricePerMillion {
  input: number
  output: number
}

export interface ResearchCostEstimate {
  /** `null` when the price of the model or of a search is unknown. */
  lowUsd: number | null
  highUsd: number | null
  searchUsd: number | null
  inputTokens: { low: number, high: number }
  outputTokens: { low: number, high: number }
}

export interface ResearchBudget {
  preset: ResearchPreset
  caps: ResearchBudgetCaps
  /** `null` when the price of the model is unknown. */
  pricePerMillion: ResearchPricePerMillion | null
  searchLevel: 'lite' | 'auto' | 'deep' | null
  estimate: ResearchCostEstimate
  /** Set only by the research mock of local and test environments. */
  mock?: true
}

/**
 * What one step used. Every step writes only its own row, so steps that run
 * at the same time never overwrite each other's counters.
 */
export interface ResearchStepUsage {
  searchCalls: number
  pageReads: number
  inputTokens: number
  outputTokens: number
  cachedInputTokens: number
  /** The known part of the cost of the tokens. */
  tokenCostUsd: number
  /** The known part of the cost of the searches and page reads. */
  searchCostUsd: number
  /** Something had no known price, so the real cost is higher. */
  hasUnknownCost: boolean
}

export interface ResearchProgress extends ResearchStepUsage {
  phase: ResearchPhase
  sources: number
  segmentsDone: number
}

export interface ResearchSettings {
  preset: ResearchPreset
  /** `null` picks Exa when the user has its key, else Brave. */
  searchProvider: ResearchSearchProvider | null
}

export interface ResearchModelSelection {
  providerId: string | null
  gatewayId: GatewayId | null
  modelId: string
}
