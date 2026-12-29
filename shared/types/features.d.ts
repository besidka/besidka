import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { DefaultModels } from '#shared/utils/default-models'
import type {
  FreeModelBanner,
  FreeModelEndDates,
  FreeModelOffTools,
  FreeModels,
} from '#shared/utils/site-offers'
import type { PersonColors, SpaceColors } from '#shared/utils/color-themes'
import type { ModelPriceTier } from '#shared/types/providers.d'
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
export interface ClientSpace extends OrganizationSummary, SpaceColors {
  /** The features whose state in this space is not the personal one. */
  activeFeatures: Partial<Record<FeatureKey, boolean>>
  /** Turned off by the organization or blocked by the site admin. */
  offFeatures: OrganizationFeatureGroupKey[]
  /** The part of `offFeatures` that the site admin blocked. */
  blockedFeatures: OrganizationFeatureGroupKey[]
  /** Model keys from `toAllowedModelKey`. Null means every model. */
  allowedModels: string[] | null
  /** Providers and gateways without a place in the picker, as key ids. */
  hiddenProviders: string[]
  /** The most expensive models of the picker. Null means any price. */
  highestPrice: ModelPriceTier | null
  /** Whether chats here may run on the keys of the site. */
  allowsFreeModels: boolean
}

/**
 * `colorTheme` is the Besidka one when nothing is saved or the feature is off,
 * and null for a visitor.
 */
export interface ClientFeaturesPayload extends PersonColors {
  features: Partial<Record<FeatureKey, ClientFeatureState>>
  isAdmin: boolean
  /** The flag, or a membership that is left after the flag was taken away. */
  hasOrganizations: boolean
  /** Whether the sign-in page offers the account of a company. */
  isCompanySignInOpen: boolean
  /** The organizations whose space the person can work in. */
  spaces: ClientSpace[]
  /** The space saved in the session, or null for the personal one. */
  activeSpaceId: string | null
  /** What the site admin set. The rest uses the defaults in the code. */
  defaultModels: DefaultModels
  /** What this person can use today without a key of their own. */
  freeModels: FreeModels
  /** Free too, but a limit of today is used up. They come back at 00:00 UTC. */
  usedUpFreeModels: FreeModels
  /** The last free day of the models in both lists above. */
  freeModelEndDates: FreeModelEndDates
  /** The switches that are off for each free chat model. */
  freeModelOffTools: FreeModelOffTools
  /** The offers to announce above the chats, the oldest first (BES-805). */
  freeModelBanners: FreeModelBanner[]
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
