import type { ChatErrorPayload } from './chat-errors.d'
import type { GatewayId } from './gateways.d'
import type {
  CustomResearchJobView,
  ResearchPreset,
  ResearchSearchProvider,
} from './research-custom.d'

export type ResearchLevel = 'quick' | 'thorough'

export type ResearchJobStatus
  = | 'pending'
    | 'running'
    | 'completed'
    | 'failed'
    | 'cancelled'

export type ResearchProviderId = 'openai' | 'google'

/**
 * A custom run can use any chat model, so its job holds the id of any direct
 * provider or gateway. `ResearchProviderId` stays for the providers that host
 * their own research agent.
 */
export type ResearchJobProviderId = ResearchProviderId | (string & {})

/**
 * Whose key a run started on, by the provider of the key. A custom run can
 * use one key for the model and another one for the search.
 */
export type ResearchKeyOwners = Partial<
  Record<string, 'user' | 'organization' | 'site'>
>

export type ResearchJobLevel = ResearchLevel | ResearchPreset

export interface ModelResearchConfig {
  tier: ResearchLevel
  assistModel: string
  costEstimate: string
  timeEstimate: string
  maxToolCalls?: number
}

export interface ResearchClarificationQuestion {
  id: string
  question: string
  kind: 'choice' | 'text'
  options?: string[]
  placeholder?: string
}

export interface ResearchClarificationResponse {
  questions: ResearchClarificationQuestion[]
  note?: string
}

export interface ResearchAnswer {
  id: string
  question: string
  answer: string
}

export interface ResearchUsage {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  toolCalls?: number
}

export type ResearchTraceKind = 'thought' | 'search' | 'read'

export interface ResearchTraceEntry {
  kind: ResearchTraceKind
  text: string
}

export interface ResearchMetadata {
  provider: ResearchJobProviderId
  level: ResearchJobLevel
  modelId: string
  durationMs?: number
  usage?: ResearchUsage
  /** Only on the report of a custom run. */
  custom?: {
    gatewayId: GatewayId | null
    searchProvider: ResearchSearchProvider
    searchCalls: number
    pageReads: number
    sourcesFound: number
    /** The known cost of tokens and searches together. */
    costUsd: number
    hasUnknownCost: boolean
    isTruncated: boolean
    isNotesOnly: boolean
    /** Why the run stopped before its report, for the person to read. */
    stopNotice?: string
  }
}

export interface ResearchJobView {
  publicId: string
  status: ResearchJobStatus
  provider: ResearchJobProviderId
  level: ResearchJobLevel
  modelId: string
  startedAt: number | null
  error: ChatErrorPayload | null
  resultMessageId: string | null
  /** The message that holds the question of this research. */
  userMessageId: string
  answers: ResearchAnswer[] | null
  /** Only on a job of a custom run. */
  custom?: CustomResearchJobView
}
