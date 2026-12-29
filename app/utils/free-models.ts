import type { AllowedModelInput } from '#shared/utils/allowed-models'
import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { SiteOfferDates } from '#shared/types/site-offers.d'
import type { FreeUse } from '~/types/free-models'
import {
  readAllowedModelKey,
  toAllowedModelKey,
} from '#shared/utils/allowed-models'
import { getModel } from '#shared/utils/model'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { formatRetirementDate } from '~/utils/retirement-notice'

/** Only the lists of free models of the answer about features. */
export type FreeModelLists = Pick<
  ClientFeaturesPayload,
  'freeModelBanners' | 'freeModelEndDates' | 'freeModels' | 'usedUpFreeModels'
>

/** The exact model: the site does not pay for the one that replaces it. */
export function toFreeModelKey(
  { gatewayId, modelId }: AllowedModelInput,
): string {
  return gatewayId ? toAllowedModelKey({ gatewayId, modelId }) : modelId
}

/** The gateway, or the provider of a direct model, whose key the site holds. */
export function getModelPayerId(
  { gatewayId, modelId }: AllowedModelInput,
): string | null {
  return gatewayId ?? getModel(modelId).provider?.id ?? null
}

export function readFreeUse(
  lists: Partial<FreeModelLists> | null | undefined,
  model: AllowedModelInput,
): FreeUse | null {
  const key = toFreeModelKey(model)
  const isUsedUp = lists?.usedUpFreeModels?.chat?.includes(key) === true

  if (!isUsedUp && !lists?.freeModels?.chat?.includes(key)) {
    return null
  }

  return { isUsedUp, endsOn: lists.freeModelEndDates?.chat?.[key] ?? null }
}

/** A gateway model shows its id, as on the keys page. */
export function getFreeModelName(key: string): string {
  const { gatewayId, modelId } = readAllowedModelKey(key)

  return gatewayId ? modelId : getModel(modelId).modelName
}

export interface FreeModelOfProvider extends FreeUse {
  key: string
  name: string
}

/** What works without a key of this provider or gateway, by its name. */
export function listFreeModelsOfProvider(
  lists: Partial<FreeModelLists> | null | undefined,
  providerOrGatewayId: string,
): FreeModelOfProvider[] {
  const keys = [
    ...lists?.freeModels?.chat ?? [],
    ...lists?.usedUpFreeModels?.chat ?? [],
  ]

  return keys.flatMap((key) => {
    const model = readAllowedModelKey(key)
    const use = readFreeUse(lists, model)

    if (!use || getModelPayerId(model) !== providerOrGatewayId) {
      return []
    }

    return {
      ...use,
      key,
      name: getFreeModelName(key),
    }
  })
}

function formatBannerDay(isoDay: string, hasYear: boolean): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: hasYear ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(isoDay))
}

function describeBannerDays({ endsOn, startsOn }: SiteOfferDates): string {
  if (!endsOn) {
    return 'right now'
  }

  const lastDay = formatBannerDay(endsOn, true)

  if (!startsOn) {
    return `until ${lastDay}`
  }

  if (startsOn === endsOn) {
    return `on ${lastDay}`
  }

  const isSameYear = startsOn.slice(0, 4) === endsOn.slice(0, 4)

  return `from ${formatBannerDay(startsOn, !isSameYear)} to ${lastDay}`
}

/** One offer in one sentence, for the banner and its preview in the admin. */
export function describeFreeBanner(
  { names, ...dates }: SiteOfferDates & { names: readonly string[] },
): string {
  const [first, second] = names
  const models = names.length > 2
    ? `${first} and ${names.length - 1} more models`
    : [first, second].filter(Boolean).join(' and ')

  return `${models} ${names.length > 1 ? 'are' : 'is'} free here `
    + `${describeBannerDays(dates)}. No key needed. Enjoy!`
}

function isLastDay({ endsOn }: FreeUse): boolean {
  return endsOn !== null && endsOn <= utcDateToday()
}

/** For the tooltip of the mark in the model picker. */
export function describeFreeUse(use: FreeUse): string {
  if (use.isUsedUp) {
    return isLastDay(use)
      ? 'Free use is over: today was the last day'
      : 'Used up for today. Free again at 00:00 UTC'
  }

  return use.endsOn
    ? `Besidka pays for it until ${formatRetirementDate(use.endsOn)}`
    : 'Besidka pays for it'
}

/** After "Choose Claude Haiku 5.5, ", for a screen reader. */
export function describeFreeChoice({ isUsedUp }: FreeUse): string {
  return isUsedUp ? 'free use is over for today' : 'free'
}

/** For the row "Paid by" in the details of a model. */
export function describeFreePayer(use: FreeUse): string {
  if (use.isUsedUp) {
    return isLastDay(use)
      ? 'Your own key, free use is over'
      : 'Besidka again from 00:00 UTC'
  }

  return use.endsOn
    ? `Besidka, until ${formatRetirementDate(use.endsOn)}`
    : 'Besidka'
}

/** For the list on the card of a key. */
export function describeFreeTime(use: FreeUse): string {
  if (use.isUsedUp) {
    return isLastDay(use) ? 'Over' : 'Used up today'
  }

  return use.endsOn
    ? `Until ${formatRetirementDate(use.endsOn)}`
    : 'No end date'
}
