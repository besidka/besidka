import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { OrganizationLimitAction } from '#shared/utils/organization-features'
import type { OrganizationRole } from '#shared/utils/organizations'

export interface KeyUsageTotals {
  /** In USD. */
  cost: number
  requests: number
  inputTokens: number
  outputTokens: number
  /** The provider did not report everything that it bills for them. */
  estimatedRequests: number
  /** Besidka does not know their price, so the cost leaves them out. */
  unpricedRequests: number
}

export interface KeyUsageOfFeature extends KeyUsageTotals {
  feature: KeyUsageFeature
}

export interface KeyUsageOfModel extends KeyUsageTotals {
  /** The provider of the key, such as `openai` or `openrouter`. */
  provider: string
  model: string
}

export interface OrganizationUsageMember extends KeyUsageTotals {
  /** `0` holds the numbers of everybody who deleted their account. */
  userId: string
  name: string | null
  email: string | null
  /** Null for a person who left. */
  role: OrganizationRole | null
  isYou: boolean
  /** A limit of their own, which can also be no limit. */
  hasOwnLimit: boolean
  /** The monthly limit in USD that counts for them, null for none. */
  monthlyLimit: number | null
}

export interface OrganizationUsagePayload {
  month: string
  /** The months that have numbers and the current one, newest first. */
  months: string[]
  /** The person that the totals, the features and the models are of. */
  member: string | null
  totals: KeyUsageTotals
  features: KeyUsageOfFeature[]
  models: KeyUsageOfModel[]
  /** Everybody in the month, whatever `member` is. */
  members: OrganizationUsageMember[]
  /** The limit in USD for everybody without one of their own. */
  memberMonthlyLimit: number | null
}

/** What a member sees about themselves. */
export interface OrganizationOwnUsagePayload {
  month: string
  cost: number
  requests: number
  unpricedRequests: number
  monthlyLimit: number | null
}

export interface OrganizationLimitEventItem {
  id: string
  action: OrganizationLimitAction
  /** The new limit in USD. */
  amount: number | null
  /** Null for the limit of everybody, or after they deleted their account. */
  memberName: string | null
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationLimitHistoryPayload {
  events: OrganizationLimitEventItem[]
}
