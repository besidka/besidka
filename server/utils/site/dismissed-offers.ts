import { asc } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

/**
 * The offers whose banner the person closed (BES-805), with the ones of this
 * request. An offer that an admin deleted leaves the list, and an id that never
 * existed does not enter it, so the list cannot grow without an end.
 */
export async function addDismissedOfferIds(
  db: ReturnType<typeof useDb>,
  userId: number,
  offerIds: readonly number[],
): Promise<number[]> {
  const [settings, offers] = await Promise.all([
    db.query.userSettings.findFirst({
      where: { userId },
      columns: { dismissedOfferIds: true },
    }),
    db
      .select({ id: schema.siteOffers.id })
      .from(schema.siteOffers)
      .orderBy(asc(schema.siteOffers.id)),
  ])
  const dismissedIds = new Set([
    ...settings?.dismissedOfferIds ?? [],
    ...offerIds,
  ])

  return offers.map(({ id }) => id).filter(id => dismissedIds.has(id))
}
