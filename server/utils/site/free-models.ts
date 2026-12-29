import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { FreeEntry } from '#shared/utils/site-offers'
import type { RequestEvent } from 'nuxt/server'
import type { FeatureRequestContext } from '~~/server/utils/features/context'
import type { OfferedModelState } from '~~/server/utils/site/spending'
import { eq } from 'drizzle-orm'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import {
  getKeyGatewayId,
  listFreeEntries,
  toFreeModelBanners,
  toFreeModelEndDates,
  toFreeModelOffTools,
  toFreeModels,
} from '#shared/utils/site-offers'
import * as schema from '~~/server/db/schema'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { getLowestHold } from '~~/server/utils/site/request-hold'
import { readOfferedModelStates } from '~~/server/utils/site/spending'
import { createSiteMarkReader } from '~~/server/utils/site/usage-marks'

type FreeModelsOfPerson = Pick<
  ClientFeaturesPayload,
  | 'freeModelBanners'
  | 'freeModelEndDates'
  | 'freeModelOffTools'
  | 'freeModels'
  | 'usedUpFreeModels'
>

const NOTHING_FREE: FreeModelsOfPerson = {
  freeModels: {},
  usedUpFreeModels: {},
  freeModelEndDates: {},
  freeModelOffTools: {},
  freeModelBanners: [],
}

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

/** Without the answer of D1 a model stays free, and the send decides. */
async function readStates(
  event: RequestEvent,
  { email, userId }: { email: string, userId: number },
  entries: readonly FreeEntry[],
): Promise<OfferedModelState[]> {
  try {
    return await readOfferedModelStates(
      useDb(),
      {
        userId,
        readSiteMarks: createSiteMarkReader(event, email),
      },
      entries.map(({ model, offerId, provider }) => {
        return {
          offerId,
          model,
          lowestCost: getLowestHold({
            modelId: model,
            provider,
            gatewayId: getKeyGatewayId(provider) ?? undefined,
          }),
        }
      }),
    )
  } catch (exception) {
    useRequestLogger(event).set({
      attributes: { freeModelStates: { error: exceptionMessage(exception) } },
    })

    return entries.map(() => 'open')
  }
}

/**
 * The models that this person can use today without a key of their own, until
 * when, what does not work with each of them, and what a banner announces.
 * Empty for a visitor, for an email that is not verified and while the feature
 * is off for the person. It only shapes the page: `withSiteKeys`, the resolver
 * and the limits decide about each request.
 */
export async function listFreeModelsForPerson(
  event: RequestEvent,
  context: FeatureRequestContext,
  offers: readonly SiteOfferEntry[],
): Promise<FreeModelsOfPerson> {
  const { userId, userState } = context

  if (userId === null || !userState?.email || !userState.emailVerified) {
    return NOTHING_FREE
  }

  const resolution = await evaluateFeature(FREE_ACCESS_FEATURE_KEY, context)

  if (!isFeatureActive(
    FREE_ACCESS_FEATURE_KEY,
    resolution,
    userState,
    null,
  )) {
    return NOTHING_FREE
  }

  const entries = listFreeEntries(
    await listOffersForAccount(userId, offers),
    utcDateToday(),
  )

  if (!entries.length) {
    return NOTHING_FREE
  }

  const states = await readStates(
    event,
    { email: userState.email, userId },
    entries,
  )
  const shown = entries.filter((_entry, index) => states[index] !== 'ended')

  function listByState(state: OfferedModelState): FreeEntry[] {
    return entries.filter((_entry, index) => states[index] === state)
  }

  const open = listByState('open')

  return {
    freeModels: toFreeModels(open),
    usedUpFreeModels: toFreeModels(listByState('used-up')),
    freeModelEndDates: toFreeModelEndDates(shown),
    freeModelOffTools: toFreeModelOffTools(shown),
    freeModelBanners: toFreeModelBanners(open),
  }
}
