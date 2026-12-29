import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type {
  FreeModelOffTools,
  FreeModels,
} from '#shared/utils/site-offers'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import { eq } from 'drizzle-orm'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import {
  listFreeModelOffTools,
  listFreeModels,
} from '#shared/utils/site-offers'
import * as schema from '~~/server/db/schema'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000

/** Leaves out an offer that asks for an older account (BES-803). */
async function listOffersForAccount(
  userId: number,
  offers: readonly SiteOfferEntry[],
): Promise<readonly SiteOfferEntry[]> {
  if (offers.every(offer => offer.minimumAccountAgeDays === null)) {
    return offers
  }

  const [user] = await useDb()
    .select({ createdAt: schema.users.createdAt })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
  const age = user ? Date.now() - user.createdAt.getTime() : 0

  return offers.filter(({ minimumAccountAgeDays }) => {
    return age >= (minimumAccountAgeDays ?? 0) * MILLISECONDS_PER_DAY
  })
}

/**
 * The models that this person can use today without a key of their own, and
 * what does not work with each of them. Empty for a visitor, for an email that
 * is not verified and while the feature is off for the person. It only shapes
 * the page: `withSiteKeys` and the resolver decide about each request.
 */
export async function listFreeModelsForPerson(
  context: FeatureRequestContext,
  offers: readonly SiteOfferEntry[],
): Promise<{
  freeModels: FreeModels
  freeModelOffTools: FreeModelOffTools
}> {
  const nothing = { freeModels: {}, freeModelOffTools: {} }

  if (context.userId === null || !context.userState?.emailVerified) {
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
  const openOffers = await listOffersForAccount(context.userId, offers)

  return {
    freeModels: listFreeModels(openOffers, today),
    freeModelOffTools: listFreeModelOffTools(openOffers, today),
  }
}
