import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import type {
  OfferableModel,
  SiteOffer,
  SiteOfferDates,
  SiteOfferEntry,
} from '#shared/types/site-offers.d'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { isUsableTextModel } from '#shared/utils/default-models'
import {
  parsePerTokenPrice,
  resolveGatewayPriceTier,
} from '#shared/utils/gateway-pricing'
import { isSelfSearchingModel } from '#shared/utils/google-data-recipient'
import { getModel } from '#shared/utils/model'
import {
  enabledGateways,
  resolveProviderMetaByKeyProviderId,
} from '#shared/utils/provider-meta'
import { getProviders } from '#shared/utils/providers'

/**
 * What a site admin can open for people on a key of the site, and when it
 * counts (BES-801). See "Free access" in
 * `docs/site-keys-and-default-models.md`.
 */

export const SITE_OFFER_MODELS_LIMIT = 50

/** What an offer can open today. The other services follow later. */
export const OPEN_OFFER_SERVICES = ['chat'] as const

const TOKENS_PER_MILLION = 1_000_000

/** `$2.00`, or `from $2.00` when a long chat costs more. */
const KNOWN_PRICE_PATTERN = /^(?:from )?\$\d/

export type SiteOfferState
  = 'stopped' | 'no-key' | 'scheduled' | 'open' | 'ended'

/** The free models of each service, as keys from `toAllowedModelKey`. */
export type FreeModels = Partial<Record<FreeAccessService, string[]>>

/** Whether the key of a provider answers a chat, unlike a key for a search. */
export function isChatKeyProvider(keyProviderId: SiteKeyProviderId): boolean {
  const kind = resolveProviderMetaByKeyProviderId(keyProviderId)?.kind

  return kind === 'provider' || kind === 'gateway'
}

export function getKeyGatewayId(
  keyProviderId: SiteKeyProviderId,
): GatewayId | null {
  const meta = resolveProviderMetaByKeyProviderId(keyProviderId)

  return enabledGateways.find(gatewayId => gatewayId === meta?.id) ?? null
}

function toOfferableModel(model: Model): OfferableModel | null {
  const { price } = model

  return isUsableTextModel(model)
    && KNOWN_PRICE_PATTERN.test(price.input)
    && KNOWN_PRICE_PATTERN.test(price.output)
    ? {
      id: model.id,
      name: model.name,
      inputPrice: price.input,
      outputPrice: price.output,
      priceTier: model.priceTier,
    }
    : null
}

function formatGatewayPrice(perToken: number): string {
  const price = perToken * TOKENS_PER_MILLION
  const digits = price > 0 && price < 0.1 ? 4 : 2

  return `$${price.toFixed(digits)}`
}

/**
 * Whether the tokens of text are all that a request of this model costs. A
 * model that makes sound or video, searches the web by itself, or takes a
 * charge for each request costs more than the page shows.
 */
function costsOnlyTextTokens(model: GatewayModel): boolean {
  const output = model.modalities?.output ?? []

  return output.length > 0
    && output.every(modality => modality === 'text')
    && !model.supportsImageGeneration
    && !model.pricing?.request
    && !isSelfSearchingModel(model.id)
}

/**
 * A model without a known price is left out, because no limit in USD would
 * hold for it.
 */
export function toOfferableGatewayModel(
  model: GatewayModel,
): OfferableModel | null {
  const input = parsePerTokenPrice(model.pricing?.input)
  const output = parsePerTokenPrice(model.pricing?.output)

  return costsOnlyTextTokens(model) && input !== null && output !== null
    ? {
      id: model.id,
      name: model.name,
      inputPrice: formatGatewayPrice(input),
      outputPrice: formatGatewayPrice(output),
      priceTier: resolveGatewayPriceTier(model),
    }
    : null
}

/** The models of the catalog that a key of this provider can open. */
export function listOfferableDirectModels(
  keyProviderId: SiteKeyProviderId,
): OfferableModel[] {
  const providerId = resolveProviderMetaByKeyProviderId(keyProviderId)?.id
  const provider = getProviders().providers.find(({ id }) => id === providerId)

  return (provider?.models ?? []).flatMap((model) => {
    return toOfferableModel(model) ?? []
  })
}

function isInDates(
  { endsOn, startsOn }: SiteOfferDates,
  today: string,
): boolean {
  return (startsOn === null || startsOn <= today)
    && (endsOn === null || endsOn >= today)
}

/** `today` is a day in UTC, such as `2027-01-31`. */
export function getSiteOfferState(
  offer: Pick<SiteOffer, 'isOpen'> & SiteOfferDates,
  hasPayingKey: boolean,
  today: string,
): SiteOfferState {
  if (offer.endsOn !== null && offer.endsOn < today) {
    return 'ended'
  }

  if (!offer.isOpen) {
    return 'stopped'
  }

  if (!hasPayingKey) {
    return 'no-key'
  }

  return isInDates(offer, today) ? 'open' : 'scheduled'
}

function isUsableEntry({ model, provider }: SiteOfferEntry): boolean {
  if (getKeyGatewayId(provider)) {
    return !isSelfSearchingModel(model)
  }

  const { model: catalogModel, provider: catalogProvider } = getModel(model)

  return catalogModel !== null
    && isUsableTextModel(catalogModel)
    && catalogProvider?.id === resolveProviderMetaByKeyProviderId(provider)?.id
}

/**
 * What is free today, in the order of the admin. A model that has retired is
 * left out, so it is never offered to anybody after its last day.
 */
export function listFreeModels(
  entries: readonly SiteOfferEntry[],
  today: string,
): FreeModels {
  const freeModels: FreeModels = {}

  for (const entry of entries) {
    if (
      !(OPEN_OFFER_SERVICES as readonly string[]).includes(entry.service)
      || !isInDates(entry, today)
      || !isUsableEntry(entry)
    ) {
      continue
    }

    const key = toAllowedModelKey({
      gatewayId: getKeyGatewayId(entry.provider),
      modelId: entry.model,
    })
    const keys = freeModels[entry.service] ?? []

    if (!keys.includes(key)) {
      freeModels[entry.service] = [...keys, key]
    }
  }

  return freeModels
}
