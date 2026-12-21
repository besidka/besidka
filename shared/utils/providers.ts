import type { Providers } from '#shared/types/providers.d'
import {
  utcDateToday,
  withActivePrices,
} from '#shared/utils/model-lifecycle'

let pricedCatalog: {
  source: Providers
  day: string
  providers: Providers
} | null = null

/**
 * The model catalog with the prices that apply today. Dated price changes
 * are applied here, once per UTC day, so every reader of the catalog sees a
 * new price from its first day without a deploy.
 */
export function getProviders(): {
  providers: Providers
} {
  const source = useRuntimeConfig().public.providers as Providers
  const day = utcDateToday()

  if (pricedCatalog?.source !== source || pricedCatalog.day !== day) {
    pricedCatalog = {
      source,
      day,
      providers: withActivePrices(source),
    }
  }

  return {
    providers: pricedCatalog.providers,
  }
}
