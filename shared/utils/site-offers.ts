import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import type {
  OfferableModel,
  SiteOffer,
  SiteOfferDates,
  SiteOfferEntry,
} from '#shared/types/site-offers.d'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { isUsableTextModel } from '#shared/utils/default-models'
import {
  getHighestGatewayRates,
  getHighestModelRates,
  getOrdinaryMessageHold,
  MIN_OFFER_LIMIT,
} from '#shared/utils/free-access-limits'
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
import { getReasoningCapability } from '#shared/utils/reasoning'
import { isAlwaysHighReasoning } from '#shared/utils/tool-switches'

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

/** The last day in UTC of each free model that has one, by the same keys. */
export type FreeModelEndDates
  = Partial<Record<FreeAccessService, Record<string, string>>>

/** What does not work in a chat with a free model, by the same keys. */
export type FreeModelOffTools = Record<string, OrganizationFeatureGroupKey[]>

/** What the banner about one offer says, only with models that work now. */
export interface FreeModelBanner extends SiteOfferDates {
  offerId: number
  /** From `toAllowedModelKey`, in the order of the admin. */
  modelKeys: string[]
}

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

function hasOnlyHighReasoning(model: Model): boolean {
  const capability = getReasoningCapability(model)

  return capability?.mode === 'levels'
    && capability.cannotDisable === true
    && capability.levels.every(level => level === 'high')
}

/**
 * Nobody knows what one message to these can cost. The multi-agent model of
 * xAI and Fugu of Sakana bill the tokens of every agent. Sakana and Juice take
 * no limit on the answer at OpenRouter, although Vercel lists one for them.
 */
const UNLIMITED_MODEL_PATTERN = /multi-agent|^(?:sakana|juice)\//

function toOfferableModel(model: Model): OfferableModel | null {
  const { price } = model
  const messageHold = getOrdinaryMessageHold((inputTokens) => {
    return getHighestModelRates(price, inputTokens)
  })

  return isUsableTextModel(model)
    && !UNLIMITED_MODEL_PATTERN.test(model.id)
    && messageHold !== null
    && KNOWN_PRICE_PATTERN.test(price.input)
    && KNOWN_PRICE_PATTERN.test(price.output)
    ? {
      id: model.id,
      name: model.name,
      inputPrice: price.input,
      outputPrice: price.output,
      priceTier: model.priceTier,
      messageHold,
      isAlwaysHighReasoning: hasOnlyHighReasoning(model),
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
 * model that makes sound or video, searches the web by itself, takes a charge
 * for each request or writes without a limit costs more than the page shows.
 */
function costsOnlyTextTokens(model: GatewayModel): boolean {
  const output = model.modalities?.output ?? []

  return output.length > 0
    && output.every(modality => modality === 'text')
    && model.hasAnswerLimit === true
    && !model.supportsImageGeneration
    && !model.pricing?.request
    && !UNLIMITED_MODEL_PATTERN.test(model.id)
    && !isSelfSearchingModel(model.id)
}

/**
 * A model without one known price is left out, because no limit in USD would
 * hold for it.
 */
export function toOfferableGatewayModel(
  model: GatewayModel,
): OfferableModel | null {
  const input = parsePerTokenPrice(model.pricing?.input)
  const output = parsePerTokenPrice(model.pricing?.output)

  const messageHold = getOrdinaryMessageHold((inputTokens) => {
    return getHighestGatewayRates(model.pricing, inputTokens)
  })

  return costsOnlyTextTokens(model)
    && input !== null
    && output !== null
    && messageHold !== null
    ? {
      id: model.id,
      name: model.name,
      inputPrice: formatGatewayPrice(input),
      outputPrice: formatGatewayPrice(output),
      priceTier: resolveGatewayPriceTier(model),
      messageHold,
      isAlwaysHighReasoning: isAlwaysHighReasoning(model.reasoning),
    }
    : null
}

/**
 * The most that one ordinary message to any of these models holds back. Every
 * limit of an offer has to be at least this, or it refuses all messages.
 */
export function getLowestOfferLimit(
  models: readonly Pick<OfferableModel, 'messageHold'>[],
): number {
  const highestHold = Math.max(
    0,
    ...models.map(({ messageHold }) => messageHold),
  )

  const cents = Math.ceil(Number((highestHold * 100).toFixed(6)))

  return Math.max(MIN_OFFER_LIMIT, cents / 100)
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

export interface FreeEntry extends SiteOfferEntry {
  /** From `toAllowedModelKey`. */
  key: string
}

/**
 * What is free today, in the order of the admin. A model that has retired is
 * left out, so it is never offered to anybody after its last day. With several
 * offers for one model the older one counts, as for its key.
 */
export function listFreeEntries(
  entries: readonly SiteOfferEntry[],
  today: string,
): FreeEntry[] {
  const freeEntries = new Map<string, FreeEntry>()

  for (const entry of entries) {
    const isOpenService = (OPEN_OFFER_SERVICES as readonly string[])
      .includes(entry.service)

    if (!isOpenService || !isInDates(entry, today) || !isUsableEntry(entry)) {
      continue
    }

    const key = toAllowedModelKey({
      gatewayId: getKeyGatewayId(entry.provider),
      modelId: entry.model,
    })
    const place = `${entry.service} ${key}`

    if (!freeEntries.has(place)) {
      freeEntries.set(place, { ...entry, key })
    }
  }

  return [...freeEntries.values()]
}

export function toFreeModels(entries: readonly FreeEntry[]): FreeModels {
  const freeModels: FreeModels = {}

  for (const { key, service } of entries) {
    freeModels[service] = [...freeModels[service] ?? [], key]
  }

  return freeModels
}

export function toFreeModelOffTools(
  entries: readonly FreeEntry[],
): FreeModelOffTools {
  return Object.fromEntries(entries
    .filter(({ service }) => service === 'chat')
    .map(({ key, offTools }) => [key, offTools]))
}

/** Without the models that are free with no last day. */
export function toFreeModelEndDates(
  entries: readonly FreeEntry[],
): FreeModelEndDates {
  const endDates: FreeModelEndDates = {}

  for (const { endsOn, key, service } of entries) {
    if (endsOn !== null) {
      endDates[service] = { ...endDates[service], [key]: endsOn }
    }
  }

  return endDates
}

/** Only chat models, because the button of the banner selects one. */
export function toFreeModelBanners(
  entries: readonly FreeEntry[],
): FreeModelBanner[] {
  const banners = new Map<number, FreeModelBanner>()

  for (const entry of entries) {
    const { endsOn, key, offerId, service, showsBanner, startsOn } = entry

    if (!showsBanner || service !== 'chat') {
      continue
    }

    const banner = banners.get(offerId)
      ?? { offerId, startsOn, endsOn, modelKeys: [] }

    banner.modelKeys.push(key)
    banners.set(offerId, banner)
  }

  return [...banners.values()]
}
