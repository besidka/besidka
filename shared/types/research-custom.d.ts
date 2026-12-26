import type { GatewayId } from './gateways.d'
import type { ReasoningLevel } from './reasoning.d'

export type ResearchEngine = 'provider' | 'custom'

export type ResearchPreset = 'quick' | 'standard' | 'max'

/** The search providers that run on a key of the user. */
export type ResearchKeySearchProvider = 'brave' | 'exa'

/** `native` is the web search that the provider of the model runs itself. */
export type ResearchSearchProvider = ResearchKeySearchProvider | 'native'

export type ResearchPhase
  = | 'planning'
    | 'researching'
    | 'writing'

export interface ResearchBudgetCaps {
  searchCalls: number
  /** Always 0 without Exa: only Exa can read a whole page. */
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
  /**
   * The level that every request of the run uses. Missing when the model has
   * no levels, and in runs from before the choice: those use the lowest one.
   */
  reasoning?: ReasoningLevel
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
  /** 0 until the plan of the run exists. */
  segmentsPlanned: number
}

export interface ResearchSettings {
  preset: ResearchPreset
  /** `null` picks Exa, then Brave, then the search of the model. */
  searchProvider: ResearchSearchProvider | null
}

export interface ResearchModelSelection {
  providerId: string | null
  gatewayId: GatewayId | null
  modelId: string
}

/** What the user accepts on the start card of a custom run. */
export interface CustomResearchStartOptions {
  gateway?: GatewayId
  preset: ResearchPreset
  /** `null` picks Exa, then Brave, then the search of the model. */
  searchProvider: ResearchSearchProvider | null
  /** What the composer shows. The server fits it to the model. */
  reasoning?: ReasoningLevel
  /** `null` only when the price of the run is unknown. */
  costCapUsd: number | null
}

export interface CustomResearchEstimateResponse {
  preset: ResearchPreset
  searchProvider: ResearchSearchProvider
  availableSearchProviders: ResearchSearchProvider[]
  caps: ResearchBudgetCaps
  estimate: ResearchCostEstimate
  /** `null` when the price of the run is unknown. */
  suggestedCostCapUsd: number | null
  /** A lower cap leaves no money for the research itself. */
  minCostCapUsd: number
}

/** The part of a job view that only a custom run has. */
export interface CustomResearchJobView {
  gatewayId: GatewayId | null
  searchProvider: ResearchSearchProvider
  preset: ResearchPreset
  caps: ResearchBudgetCaps
  costCapUsd: number | null
  progress: ResearchProgress | null
  /** The user asked for the report with what is found so far. */
  isStopping: boolean
}
