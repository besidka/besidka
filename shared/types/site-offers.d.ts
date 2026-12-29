import type { ModelPriceTier } from '#shared/types/providers.d'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { OfferTools } from '#shared/utils/site-offer-tools'

/** One thing that an offer opens. A search has an empty `model`. */
export interface SiteOfferItem {
  service: FreeAccessService
  /** The exact id that the provider or the gateway gets. */
  model: string
}

/** Whole days in UTC, both included. Null means no limit on that side. */
export interface SiteOfferDates {
  startsOn: string | null
  endsOn: string | null
}

export interface SiteOffer extends SiteOfferDates {
  id: number
  provider: SiteKeyProviderId
  /** False until an admin opens it, and after a stop. */
  isOpen: boolean
  /** In the order of the admin: the first one becomes the default. */
  items: SiteOfferItem[]
  /** Every switch, also the ones that nobody changed. */
  tools: OfferTools
}

/** An item with what decides on which days it counts. */
export interface SiteOfferEntry extends SiteOfferItem, SiteOfferDates {
  provider: SiteKeyProviderId
  /** What does not work in a chat with this model. */
  offTools: OrganizationFeatureGroupKey[]
}

/** A model that an admin can put in an offer. */
export interface OfferableModel {
  id: string
  name: string
  /** USD for a million tokens, such as `$1.00`. */
  inputPrice: string
  outputPrice: string
  priceTier: ModelPriceTier | null
  /** It has no level below High, so the switch cannot lower it. */
  isAlwaysHighReasoning?: boolean
}
