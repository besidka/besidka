import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type {
  FinishedRequest,
  MeterLanguageModelInput,
  PricedRequest,
  StartedRequest,
} from '~~/server/utils/keys/model-meter'
import {
  classifyRequestError,
} from '~~/server/utils/organizations/telemetry/record'
import { isBillingError } from '~~/server/utils/site/billing-error'
import { stopSiteOffers } from '~~/server/utils/site/offer-stop'
import { withProviderUserId } from '~~/server/utils/site/provider-user-id'
import { holdRequest } from '~~/server/utils/site/request-hold'
import {
  releaseReservation,
  reserveSpending,
  settleReservation,
} from '~~/server/utils/site/spending'

const MILLISECONDS_PER_SECOND = 1000

/** The provider counted no token for an answer that has text. */
function hasNoCount({ outputCharacters, usage }: FinishedRequest): boolean {
  const tokens = (usage?.inputTokens.total ?? 0)
    + (usage?.outputTokens.total ?? 0)

  return tokens === 0 && (usage === undefined || outputCharacters > 0)
}

/**
 * One request to a model on a key of the site (BES-802). It throws before the
 * request leaves when a limit refuses it. After that the reservation always
 * ends in one of three ways: with the real cost, with the most that a broken
 * request can have cost, or with nothing when the provider refused it.
 */
export async function startSiteRequest(
  { feature, gatewayId, key, modelId, pricing, scope }: MeterLanguageModelInput,
  params: LanguageModelV4CallOptions,
  price: (request: FinishedRequest) => PricedRequest,
): Promise<StartedRequest> {
  const db = useDb()
  const offerId = key.owner.id
  const hold = holdRequest(
    scope,
    { modelId, provider: key.provider, gatewayId, pricing },
    params,
  )
  const heldParams = await withProviderUserId(
    key.provider,
    scope.userId,
    hold.params,
  )
  const reservationId = await reserveSpending(db, {
    scope,
    offerId,
    feature: feature ?? scope.feature ?? 'chat',
    provider: key.provider,
    model: modelId,
    cost: hold.cost,
    minimumCost: hold.minimumCost,
  })
  const startedAt = Date.now()

  async function settle(request: PricedRequest): Promise<void> {
    await settleReservation(db, { id: reservationId, offerId }, {
      ...request,
      cost: request.cost ?? hold.cost,
      isEstimated: request.isEstimated || request.cost === null,
    })
  }

  function getUnreported(outputCharacters: number): PricedRequest {
    const seconds = (Date.now() - startedAt) / MILLISECONDS_PER_SECOND

    return {
      cost: hold.getUnreportedCost(outputCharacters, seconds),
      isEstimated: true,
      inputTokens: 0,
      outputTokens: 0,
    }
  }

  return {
    params: heldParams,
    async finish(request) {
      const priced = price(request)

      const isUncounted = hasNoCount(request)
        && (priced.isEstimated || !priced.cost)

      await settle(isUncounted
        ? getUnreported(request.outputCharacters)
        : priced)
    },
    async fail(exception) {
      if (isBillingError(exception)) {
        await stopSiteOffers(db, {
          provider: key.provider as SiteKeyProviderId,
          reason: 'billing',
        })
      }
    },
    async drop(exception) {
      if (typeof classifyRequestError(exception)?.status === 'number') {
        await releaseReservation(db, reservationId)
      } else {
        await settle(getUnreported(0))
      }
    },
  }
}
