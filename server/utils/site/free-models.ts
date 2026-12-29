import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type {
  FreeModelOffTools,
  FreeModels,
} from '#shared/utils/site-offers'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import {
  listFreeModelOffTools,
  listFreeModels,
} from '#shared/utils/site-offers'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'

/**
 * The models that this person can use today without a key of their own, and
 * what does not work with each of them. Empty for a visitor and while the
 * feature is off for the person. It only shapes the page: `withSiteKeys` and
 * the resolver decide about each request.
 */
export async function listFreeModelsForPerson(
  context: FeatureRequestContext,
  offers: readonly SiteOfferEntry[],
): Promise<{
  freeModels: FreeModels
  freeModelOffTools: FreeModelOffTools
}> {
  const nothing = { freeModels: {}, freeModelOffTools: {} }

  if (context.userId === null) {
    return nothing
  }

  const resolution = await evaluateFeature(FREE_ACCESS_FEATURE_KEY, context)

  if (!isFeatureActive(
    FREE_ACCESS_FEATURE_KEY,
    resolution,
    context.userState,
    null,
  )) {
    return nothing
  }

  const today = utcDateToday()

  return {
    freeModels: listFreeModels(offers, today),
    freeModelOffTools: listFreeModelOffTools(offers, today),
  }
}
