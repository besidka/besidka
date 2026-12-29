import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type { FreeModels } from '#shared/utils/site-offers'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import { listFreeModels } from '#shared/utils/site-offers'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'

/**
 * The models that this person can use today without a key of their own. Empty
 * for a visitor and while the feature is off for the person. It only shapes
 * the page: `withSiteKeys` and the resolver decide about each request.
 */
export async function listFreeModelsForPerson(
  context: FeatureRequestContext,
  offers: readonly SiteOfferEntry[],
): Promise<FreeModels> {
  if (context.userId === null) {
    return {}
  }

  const resolution = await evaluateFeature(FREE_ACCESS_FEATURE_KEY, context)

  if (!isFeatureActive(
    FREE_ACCESS_FEATURE_KEY,
    resolution,
    context.userState,
    null,
  )) {
    return {}
  }

  return listFreeModels(offers, utcDateToday())
}
