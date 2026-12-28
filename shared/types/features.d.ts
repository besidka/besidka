import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type { OrganizationSummary } from '#shared/types/organizations.d'
import type {
  FeatureKey,
  FeatureKeyKind,
  FeatureOptIn,
  FeatureSpend,
  FeatureStage,
} from '#shared/utils/features/registry'

export interface ClientFeatureState {
  enabled: boolean
  active: boolean
  variant: string | null
}

/** What an organization allows, applied to what the person has. */
export interface ClientSpace extends OrganizationSummary {
  /** The features whose state in this space is not the personal one. */
  activeFeatures: Partial<Record<FeatureKey, boolean>>
  /** Turned off by the organization or blocked by the site admin. */
  offFeatures: OrganizationFeatureGroupKey[]
  /** The part of `offFeatures` that the site admin blocked. */
  blockedFeatures: OrganizationFeatureGroupKey[]
  /** Model keys from `toAllowedModelKey`. Null means every model. */
  allowedModels: string[] | null
}

export interface ClientFeaturesPayload {
  features: Partial<Record<FeatureKey, ClientFeatureState>>
  isAdmin: boolean
  /** The flag, or a membership that is left after the flag was taken away. */
  hasOrganizations: boolean
  /** Whether the sign-in page offers the account of a company. */
  isCompanySignInOpen: boolean
  /** The organizations whose space the person can work in. */
  spaces: ClientSpace[]
  /**
   * The saved colors of the person, the Besidka ones when nothing is saved or
   * the feature is off. Null for a visitor.
   */
  colorTheme: ColorThemeChoice | null
  /** The space saved in the session, or null for the personal one. */
  activeSpaceId: string | null
}

export interface LabsFeature {
  key: FeatureKey
  title: string
  description: string
  stage: FeatureStage
  spend: FeatureSpend
  optIn: FeatureOptIn
  requires: { keyKinds: FeatureKeyKind[] }
  parent: FeatureKey | null
  optedIn: boolean
  active: boolean
}

export interface LabsPayload {
  features: LabsFeature[]
  objectedToExperiments: boolean
}
