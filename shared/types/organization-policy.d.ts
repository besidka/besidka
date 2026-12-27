import type {
  OrganizationFeatureGroupKey,
  OrganizationFeatureState,
  OrganizationPolicyAction,
} from '#shared/utils/organization-features'

/** What the page of the owners and admins shows. */
export interface OrganizationPolicyPayload {
  features: Record<OrganizationFeatureGroupKey, OrganizationFeatureState>
  /** Model keys from `toAllowedModelKey`. Null means every model. */
  allowedModels: string[] | null
  /** False while members may use their own keys. */
  isPaidByOrganization: boolean
  /** What the site admin does not let this organization use. */
  blockedFeatures: OrganizationFeatureGroupKey[]
}

export interface OrganizationPolicyEventItem {
  id: string
  action: OrganizationPolicyAction
  /** Null for a change of the models. */
  feature: OrganizationFeatureGroupKey | null
  /** How many models were chosen. */
  models: number | null
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationPolicyHistoryPayload {
  events: OrganizationPolicyEventItem[]
}
