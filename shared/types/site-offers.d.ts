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

/** In USD. Null only in an offer from before BES-802 or BES-803. */
export interface SiteOfferLimits {
  /** For one person in one day in UTC. */
  personDailyLimit: number | null
  /** For everybody behind one IP address in one day in UTC. */
  networkDailyLimit: number | null
  /** For everybody together in one day in UTC. */
  siteDailyLimit: number | null
  /** For the whole time of the offer. */
  totalLimit: number | null
}

/** Who can use an offer, next to a verified email that every one needs. */
export interface SiteOfferAudience {
  /** Null lets a new account in at once. */
  minimumAccountAgeDays: number | null
}

export interface SiteOffer
  extends SiteOfferDates, SiteOfferLimits, SiteOfferAudience {
  id: number
  provider: SiteKeyProviderId
  /** False until an admin opens it, and after a stop. */
  isOpen: boolean
  /** Announces the offer above the chats while it is open (BES-805). */
  showsBanner: boolean
  /** In the order of the admin: the first one becomes the default. */
  items: SiteOfferItem[]
  /** Every switch, also the ones that nobody changed. */
  tools: OfferTools
}

/** An item with what decides on which days and for whom it counts. */
export interface SiteOfferEntry
  extends SiteOfferItem, SiteOfferDates, SiteOfferAudience {
  offerId: number
  provider: SiteKeyProviderId
  /** An answer that KV kept from before BES-805 has none. */
  showsBanner?: boolean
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
  /**
   * In USD, what an ordinary message holds back until its real cost is known.
   * A limit for a person below it would refuse every message.
   */
  messageHold: number
  /** It has no level below High, so the switch cannot lower it. */
  isAlwaysHighReasoning?: boolean
}
