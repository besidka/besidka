import type {
  Model,
  ModelPriceChange,
  Providers,
} from '#shared/types/providers.d'

export interface LifecycleModel {
  status?: string
  retiredAt?: string
}

interface DatedChange {
  from: string
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * Today's date as `YYYY-MM-DD` in UTC. Retirement dates and dated prices are
 * compared against it on the server and in the browser alike, so both agree
 * on the day a model retires or a price changes.
 */
export function utcDateToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

function toIsoDate(value: string): string | null {
  if (ISO_DATE_PATTERN.test(value)) {
    return value
  }

  const time = Date.parse(value)

  if (Number.isNaN(time)) {
    return null
  }

  return new Date(time).toISOString().slice(0, 10)
}

/**
 * Whether the provider's shutdown day (`retiredAt`) has come. A model is
 * retired from the start of that day in UTC, because providers rarely say
 * at what hour they switch a model off.
 */
export function isModelRetired(
  model: LifecycleModel,
  now: Date = new Date(),
): boolean {
  if (!model.retiredAt) {
    return false
  }

  const retiredOn = toIsoDate(model.retiredAt)

  if (!retiredOn) {
    return false
  }

  return retiredOn <= utcDateToday(now)
}

/**
 * Whether a model belongs in the Legacy section and can no longer be used
 * for a new request: the catalog marks it deprecated, or its shutdown day
 * has passed. Every check that used to read `status === 'deprecated'` goes
 * through here, so a model retires on its date without a deploy.
 */
export function isModelLegacy(
  model: LifecycleModel,
  now: Date = new Date(),
): boolean {
  return model.status === 'deprecated' || isModelRetired(model, now)
}

/**
 * The newest dated price that applies today, or `null` while every change
 * is still ahead. Changes may come in any order.
 */
export function findActivePriceChange<T extends DatedChange>(
  changes: readonly T[] | undefined,
  now: Date = new Date(),
): T | null {
  if (!changes?.length) {
    return null
  }

  const today = utcDateToday(now)
  let active: T | null = null

  for (const change of changes) {
    if (change.from > today) {
      continue
    }

    if (!active || change.from > active.from) {
      active = change
    }
  }

  return active
}

/**
 * The next dated price after today, for the model detail notice.
 */
export function findUpcomingPriceChange<T extends DatedChange>(
  changes: readonly T[] | undefined,
  now: Date = new Date(),
): T | null {
  if (!changes?.length) {
    return null
  }

  const today = utcDateToday(now)
  let upcoming: T | null = null

  for (const change of changes) {
    if (change.from <= today) {
      continue
    }

    if (!upcoming || change.from < upcoming.from) {
      upcoming = change
    }
  }

  return upcoming
}

/**
 * The model with the price that applies today. A model without a dated
 * change that has come is returned as it is, so callers can compare by
 * identity.
 */
export function withActivePrice(model: Model, now: Date = new Date()): Model {
  const change = findActivePriceChange<ModelPriceChange>(
    model.priceChanges,
    now,
  )

  if (!change) {
    return model
  }

  return {
    ...model,
    price: change.price,
    priceTier: change.priceTier,
  }
}

/**
 * Every provider with today's prices. Providers and models without a dated
 * change that has come keep their identity.
 */
export function withActivePrices(
  providers: Providers,
  now: Date = new Date(),
): Providers {
  return providers.map((provider) => {
    let changed = false
    const models = provider.models.map((model) => {
      const priced = withActivePrice(model, now)

      if (priced !== model) {
        changed = true
      }

      return priced
    })

    return changed ? { ...provider, models } : provider
  })
}
