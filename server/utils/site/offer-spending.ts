import type { SiteOfferLimits } from '#shared/types/site-offers.d'
import { and, eq, isNotNull } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

/** What the code that manages an offer needs of its spending (BES-802). */

type DbClient = Pick<ReturnType<typeof useDb>, 'delete' | 'select' | 'update'>

/** The period of the row that counts since the offer was made. */
export const TOTAL_PERIOD = 'total'

const {
  siteOffers, siteOfferSpending, siteUsageMarks, siteUsageReservations,
} = schema

/** An offer from before the limits pays for nothing. */
export function hasLimits() {
  return and(
    isNotNull(siteOffers.personDailyLimit),
    isNotNull(siteOffers.networkDailyLimit),
    isNotNull(siteOffers.siteDailyLimit),
    isNotNull(siteOffers.totalLimit),
  )
}

/** For the batch that deletes an offer. The usage of its people stays. */
export function deleteSpendingOfOffer(db: DbClient, offerId: number) {
  return [
    db
      .delete(siteOfferSpending)
      .where(eq(siteOfferSpending.offerId, offerId)),
    db
      .delete(siteUsageReservations)
      .where(eq(siteUsageReservations.offerId, offerId)),
    db
      .delete(siteUsageMarks)
      .where(eq(siteUsageMarks.offerId, offerId)),
  ] as const
}

/** The owner gets the email about 80% again, for one period or for all. */
export function restartLimitAlerts(
  db: DbClient,
  offerId: number,
  period?: string,
) {
  return db
    .update(siteOfferSpending)
    .set({ alertedAt: null })
    .where(and(
      eq(siteOfferSpending.offerId, offerId),
      period ? eq(siteOfferSpending.period, period) : undefined,
    ))
}

/** What the offer has cost since it was made, in USD. */
export async function readTotalSpent(
  db: DbClient,
  offerId: number,
): Promise<number> {
  const [row] = await db
    .select({ cost: siteOfferSpending.cost })
    .from(siteOfferSpending)
    .where(and(
      eq(siteOfferSpending.offerId, offerId),
      eq(siteOfferSpending.period, TOTAL_PERIOD),
    ))

  return row?.cost ?? 0
}

export function haveLimitsChanged(
  before: SiteOfferLimits,
  after: SiteOfferLimits,
): boolean {
  return before.siteDailyLimit !== after.siteDailyLimit
    || before.totalLimit !== after.totalLimit
}
