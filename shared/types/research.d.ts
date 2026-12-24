import type { ChatErrorPayload } from './chat-errors.d'
import type { ResearchPreset } from './research-custom.d'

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
  answers: ResearchAnswer[] | null
}
