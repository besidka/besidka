import type {
  BACKGROUND_COST_LIMITS_USD,
  BACKGROUND_RUN_REASONS,
  BACKGROUND_RUN_STATUSES,
} from '#shared/utils/background-tasks'

export type BackgroundRunStatus = typeof BACKGROUND_RUN_STATUSES[number]

export type BackgroundRunReason = typeof BACKGROUND_RUN_REASONS[number]

export type BackgroundCostLimitUsd = typeof BACKGROUND_COST_LIMITS_USD[number]

export interface BackgroundTaskSettings {
  /** What one background run may spend before it stops and waits. */
  costLimitUsd: BackgroundCostLimitUsd
}

/** What the chat page sees of the background part of a reply. */
export interface BackgroundRunView {
  id: string
  status: BackgroundRunStatus
  reason: BackgroundRunReason | null
  messageId: string | null
  round: number
  costLimitUsd: number
  error: string | null
}
