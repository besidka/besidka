import type { SiteOffer } from '#shared/types/site-offers.d'
import type { OfferStopReason } from '#shared/utils/free-access-limits'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import { and, eq, sql } from 'drizzle-orm'
import { log } from 'evlog'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  SITE_OFFER_AUDIT_ACTION,
  listSiteOffers,
  toAuditOffer,
} from '~~/server/utils/site/offers'
import { sendOfferStopped } from '~~/server/utils/site/owner-emails'
import { refreshSiteSnapshot } from '~~/server/utils/site/snapshot'

/**
 * Besidka stops an offer by itself when its total is spent or when the
 * provider does not bill the key any more (BES-802). Only an admin opens it
 * again.
 */

type DbClient = ReturnType<typeof useDb>

const { featureAuditLog, siteOffers } = schema

/**
 * Many requests can ask for the same stop at once. The audit row goes in only
 * while the offer is open, so exactly one of them records it and tells the
 * owner.
 */
async function stopOffer(
  db: DbClient,
  offer: SiteOffer,
  reason: OfferStopReason,
): Promise<boolean> {
  const now = new Date()
  const isStillOpen = and(
    eq(siteOffers.id, offer.id),
    eq(siteOffers.isOpen, true),
  )
  const after = {
    change: 'stopped',
    reason,
    ...toAuditOffer({ ...offer, isOpen: false }),
  }

  const [, stopped] = await db.batch([
    db
      .insert(featureAuditLog)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          actorUserId: sql<null>`null`.as('actor_user_id'),
          actorKind: sql<'system'>`'system'`.as('actor_kind'),
          clientId: sql<null>`null`.as('client_id'),
          action: sql<string>`${SITE_OFFER_AUDIT_ACTION}`.as('action'),
          flag: sql<null>`null`.as('flag'),
          targetUserId: sql<null>`null`.as('target_user_id'),
          targetOrganizationId: sql<null>`null`
            .as('target_organization_id'),
          before: sql<Record<string, unknown>>`
            ${JSON.stringify(toAuditOffer(offer))}
          `.as('before'),
          after: sql<Record<string, unknown>>`${JSON.stringify(after)}`
            .as('after'),
          createdAt: sql<Date>`${Math.floor(now.getTime() / 1000)}`
            .as('created_at'),
        })
        .from(siteOffers)
        .where(isStillOpen)),
    db
      .update(siteOffers)
      .set({ isOpen: false, updatedAt: now })
      .where(isStillOpen)
      .returning({ id: siteOffers.id }),
  ])

  return stopped.length > 0
}

/**
 * Stops one offer, or every open offer on the key of a provider. It never
 * throws: the caller already has an error for the person.
 */
export async function stopSiteOffers(
  db: DbClient,
  { reason, ...target }: { reason: OfferStopReason } & (
    { offerId: number } | { provider: SiteKeyProviderId }
  ),
): Promise<void> {
  try {
    const offers = 'offerId' in target
      ? await listSiteOffers(db, target.offerId)
      : (await listSiteOffers(db)).filter(({ provider }) => {
        return provider === target.provider
      })
    const stopped: SiteOffer[] = []

    for (const offer of offers) {
      if (offer.isOpen && await stopOffer(db, offer, reason)) {
        stopped.push(offer)
      }
    }

    if (!stopped[0]) {
      return
    }

    log.warn({
      action: 'site-offer-stopped',
      attributes: {
        siteOffer: { reason, offerIds: stopped.map(({ id }) => id) },
      },
    })

    await refreshSiteSnapshot({ db, kv: useKV() })
    await sendOfferStopped(stopped[0].provider, reason)
  } catch (exception) {
    log.error({
      action: 'site-offer-not-stopped',
      attributes: { siteOffer: { reason, ...exceptionSummary(exception) } },
    })
  }
}
