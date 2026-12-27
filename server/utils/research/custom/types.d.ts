import type { GatewayId } from '#shared/types/gateways.d'
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type { SupportedProviderId } from '#shared/types/providers.d'
import type {
  ResearchKeyOwners,
  ResearchTraceEntry,
} from '#shared/types/research.d'
import type {
  ResearchBudget,
  ResearchPhase,
  ResearchProgress,
  ResearchSearchProvider,
  ResearchStepUsage,
} from '#shared/types/research-custom.d'
import type { ResearchSource } from '~~/server/utils/research/types.d'
import type { SpaceId } from '~~/server/utils/spaces/filters'

export interface ResearchPlanPart {
  title: string
  questions: string[]
}

export interface ResearchPlan {
  /** The language of the report, such as `English`, if the model named it. */
  language?: string
  /** What the request means, in a chat where it points to earlier messages. */
  subject?: string
  title: string
  parts: ResearchPlanPart[]
}

export interface ResearchEvidenceSource {
  /** `S1`, `S2` and so on, unique inside one segment. */
  id: string
  url: string
  title: string
  publishedDate?: string
}

export interface ResearchNotes {
  title: string
  notes: string
  sources: ResearchEvidenceSource[]
}

export interface ResearchReport {
  text: string
  /** The sources that the report cites, in the order of their numbers. */
  sources: ResearchSource[]
  /** The model stopped before the end of the report. */
  isTruncated: boolean
  /** The model could not write a report, so these are the raw notes. */
  isNotesOnly: boolean
  /** Why the run stopped before its report. */
  stopNotice?: string
}

export interface CustomResearchSelection {
  providerId: SupportedProviderId | null
  gatewayId: GatewayId | null
  modelId: string
}

/** The part of the job row that the steps read. */
export interface CustomResearchJob {
  id: string
  /** The space of the chat: the job uses the keys of this space. */
  organizationId: SpaceId
  userId: number
  /** Whose keys the run started on, `null` before BES-793. */
  keyOwners: ResearchKeyOwners | null
  selection: CustomResearchSelection
  searchProvider: ResearchSearchProvider
  budget: ResearchBudget
  costCapUsd: number | null
  startedAt: number
  stopRequested: boolean
}

export interface ResearchStepRow {
  name: string
  status: 'running' | 'done' | 'failed'
  usage: ResearchStepUsage | null
  sources: number | null
  trace: ResearchTraceEntry[] | null
}

export interface ResearchStepProgress {
  usage: ResearchStepUsage
  sources: number
  trace: ResearchTraceEntry[]
}

/** What a running step learns about its job each time it saves. */
export interface ResearchRunSignal {
  isActive: boolean
  stopRequested: boolean
}

export type ResearchOutcome
  = | { kind: 'completed', report: ResearchReport }
    | { kind: 'failed', error: ChatErrorPayload }

export interface ResearchRunTotals {
  progress: ResearchProgress
  phase: ResearchPhase
}
