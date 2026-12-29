import type { SiteOffer, SiteOfferDates } from '#shared/types/site-offers.d'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { OfferStopReason } from '#shared/utils/free-access-limits'
import type { SiteOfferState } from '#shared/utils/site-offers'
import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'
import { formatOfferAmount } from '#shared/utils/free-access-limits'
import { getModel } from '#shared/utils/model'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { OFFER_TOOL_KEYS, getOfferToolLabel } from '#shared/utils/site-offer-tools'
import { getSiteOfferState } from '#shared/utils/site-offers'
import { describeUnknownAdminChange, readAdminRecord } from '~/utils/admin-list'
import { formatRetirementDate } from '~/utils/retirement-notice'

export const ADMIN_SITE_OFFERS_HISTORY_KEY = 'admin-site-offers-history'

/** How many models a line of the history names before it only counts them. */
const NAMED_MODELS = 5

export const SITE_OFFER_BADGES: Record<
  SiteOfferState,
  { label: string, class: string }
> = {
  'open': { label: 'Open', class: 'badge-success' },
  'scheduled': { label: 'Scheduled', class: 'badge-info' },
  'no-key': { label: 'No key', class: 'badge-warning' },
  'ended': { label: 'Ended', class: '' },
  'stopped': { label: 'Closed', class: '' },
}

const CHANGE_TEXTS: Record<string, string> = {
  created: 'Offer added',
  changed: 'Offer changed',
  opened: 'Offer opened',
  stopped: 'Offer stopped',
  deleted: 'Offer deleted',
}

/** Why Besidka stopped an offer without an admin. */
const STOP_REASON_TEXTS: Record<OfferStopReason, string> = {
  'total-limit': 'Stopped by itself: the total was spent',
  'billing': 'Stopped by itself: a billing problem at the provider',
}

export function getSiteKeyLabel(keyProviderId: string): string {
  return resolveProviderMetaByKeyProviderId(keyProviderId)?.label
    ?? keyProviderId
}

function describeDates({ endsOn, startsOn }: SiteOfferDates): string {
  const from = startsOn ? `from ${formatRetirementDate(startsOn)}` : ''
  const until = endsOn ? `until ${formatRetirementDate(endsOn)}` : ''

  return [from, until].filter(Boolean).join(' ')
}

/** A stop of `offer` does not close these: another offer has them open. */
export function listModelsFreeElsewhere(
  offer: SiteOffer,
  offers: readonly SiteOffer[],
  payingProviders: readonly SiteKeyProviderId[],
): string[] {
  const hasPayingKey = payingProviders.includes(offer.provider)

  return offers.filter((other) => {
    return other.id !== offer.id
      && other.provider === offer.provider
      && getSiteOfferState(other, hasPayingKey, utcDateToday()) === 'open'
  }).flatMap(({ items }) => items.map(({ model }) => model))
}

/** One sentence under the name of the provider. The days are in UTC. */
export function describeSiteOfferState(
  state: SiteOfferState,
  dates: SiteOfferDates,
): string {
  const endsOn = dates.endsOn ? formatRetirementDate(dates.endsOn) : null

  switch (state) {
    case 'open':
      return endsOn ? `Free until ${endsOn}, that day too.` : 'Free now.'
    case 'scheduled':
      return `Opens by itself. Free ${describeDates(dates)}.`
    case 'no-key':
      return 'Opened, but the site has no key that can pay, so nothing is '
        + 'free.'
    case 'ended':
      return `The last day was ${endsOn}. Choose a later one to open it again.`
    case 'stopped':
      return 'Nothing here is free until you open the offer.'
  }
}

function describeModels(value: unknown): string {
  const models = Array.isArray(value)
    ? value.filter(model => typeof model === 'string')
    : []
  const names = models.slice(0, NAMED_MODELS).map((modelId) => {
    return getModel(modelId).model?.name ?? modelId
  })

  return models.length > NAMED_MODELS
    ? `${names.join(', ')} and ${models.length - NAMED_MODELS} more`
    : names.join(', ')
}

/** A change from before the switches has no list of them. */
function describeTools(value: unknown): string {
  if (!Array.isArray(value)) {
    return ''
  }

  const names = OFFER_TOOL_KEYS
    .filter(key => value.includes(key))
    .map(getOfferToolLabel)

  return names.length ? `with ${names.join(', ')}` : 'with no tools'
}

/**
 * A change from before BES-802 has no limits, and one from before BES-803 has
 * none for a network.
 */
function describeLimits(after: Record<string, unknown>): string {
  const {
    networkDailyLimit, personDailyLimit, siteDailyLimit, totalLimit,
  } = after

  if (
    typeof personDailyLimit !== 'number'
    || typeof siteDailyLimit !== 'number'
    || typeof totalLimit !== 'number'
  ) {
    return ''
  }

  const network = typeof networkDailyLimit === 'number'
    ? `${formatOfferAmount(networkDailyLimit)} a day per network, `
    : ''

  return `up to ${formatOfferAmount(personDailyLimit)} a day per person, `
    + network
    + `${formatOfferAmount(siteDailyLimit)} a day and `
    + `${formatOfferAmount(totalLimit)} in total`
}

function describeAudience(
  { minimumAccountAgeDays: days }: Record<string, unknown>,
): string {
  return typeof days === 'number'
    ? `for accounts from ${days} ${days === 1 ? 'day' : 'days'} old`
    : ''
}

/** A change from before BES-805 has no banner. */
function describeBanner({ showsBanner }: Record<string, unknown>): string {
  if (typeof showsBanner !== 'boolean') {
    return ''
  }

  return showsBanner ? 'banner on' : 'banner off'
}

function isStopReason(value: unknown): value is OfferStopReason {
  return typeof value === 'string' && Object.hasOwn(STOP_REASON_TEXTS, value)
}

export function describeSiteOfferChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  const after = readAdminRecord(entry.after)
  const changeText = isStopReason(after?.reason)
    ? STOP_REASON_TEXTS[after.reason]
    : CHANGE_TEXTS[String(after?.change)]

  if (!after || !changeText || typeof after.provider !== 'string') {
    return describeUnknownAdminChange(entry)
  }

  const dates = describeDates({
    startsOn: typeof after.startsOn === 'string' ? after.startsOn : null,
    endsOn: typeof after.endsOn === 'string' ? after.endsOn : null,
  })
  const models = describeModels(after.models)

  return {
    title: `${getSiteKeyLabel(after.provider)}: ${changeText}`,
    details: [
      models,
      dates,
      describeTools(after.tools),
      describeLimits(after),
      describeAudience(after),
      describeBanner(after),
    ]
      .filter(Boolean)
      .join(', ') || null,
  }
}
