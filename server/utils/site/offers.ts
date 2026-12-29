import type {
  SiteOffer,
  SiteOfferAudience,
  SiteOfferDates,
  SiteOfferItem,
  SiteOfferLimits,
} from '#shared/types/site-offers.d'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import type { OfferTools } from '#shared/utils/site-offer-tools'
import type { SQL } from 'drizzle-orm'
import { asc, eq, sql } from 'drizzle-orm'
import { formatOfferAmount } from '#shared/utils/free-access-limits'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import {
  OFFER_TOOL_KEYS,
  readOfferTools,
} from '#shared/utils/site-offer-tools'
import * as schema from '~~/server/db/schema'
import {
  buildAuditInsert,
  buildAuditValues,
  logFeatureAccess,
  throwAdminError,
} from '~~/server/utils/features/admin'
import { listSiteKeys } from '~~/server/utils/keys/site-store'
import {
  deleteSpendingOfOffer,
  haveLimitsChanged,
  readTotalSpent,
  restartLimitAlerts,
} from '~~/server/utils/site/offer-spending'
import { refreshSiteSnapshot } from '~~/server/utils/site/snapshot'

/**
 * Lists and changes what is free on the keys of the site (BES-801). An offer
 * is saved closed, and only `setSiteOfferState` opens it, so an old page that
 * saves its models can never open an offer that was stopped meanwhile. Every
 * change goes into one batch with its audit row.
 */

export const SITE_OFFER_AUDIT_ACTION = 'site-offer.set'

type DbClient = FeatureAdminContext['db']

export interface SiteOfferInput
  extends SiteOfferDates, SiteOfferLimits, SiteOfferAudience {
  showsBanner: boolean
  items: SiteOfferItem[]
  tools: OfferTools
}

export type SiteOfferChange
  = 'created' | 'changed' | 'opened' | 'stopped' | 'deleted'

const { featureAuditLog, siteOfferItems, siteOffers } = schema

export async function listSiteOffers(
  db: Pick<DbClient, 'select'>,
  offerId?: number,
): Promise<SiteOffer[]> {
  const rows = await db
    .select({
      id: siteOffers.id,
      provider: siteOffers.provider,
      isOpen: siteOffers.isOpen,
      startsOn: siteOffers.startsOn,
      endsOn: siteOffers.endsOn,
      tools: siteOffers.tools,
      personDailyLimit: siteOffers.personDailyLimit,
      networkDailyLimit: siteOffers.networkDailyLimit,
      siteDailyLimit: siteOffers.siteDailyLimit,
      totalLimit: siteOffers.totalLimit,
      minimumAccountAgeDays: siteOffers.minimumAccountAgeDays,
      showsBanner: siteOffers.showsBanner,
      service: siteOfferItems.service,
      model: siteOfferItems.model,
    })
    .from(siteOffers)
    .leftJoin(siteOfferItems, eq(siteOfferItems.offerId, siteOffers.id))
    .where(offerId === undefined ? undefined : eq(siteOffers.id, offerId))
    .orderBy(asc(siteOffers.id), asc(siteOfferItems.id))
  const offers = new Map<number, SiteOffer>()

  for (const { model, service, ...row } of rows) {
    const offer = offers.get(row.id) ?? {
      ...row,
      showsBanner: row.showsBanner === true,
      tools: readOfferTools(row.tools),
      items: [],
    }

    if (service !== null && model !== null) {
      offer.items.push({ service, model })
    }

    offers.set(row.id, offer)
  }

  return [...offers.values()]
}

export async function requireSiteOffer(
  db: Pick<DbClient, 'select'>,
  offerId: number,
): Promise<SiteOffer> {
  const [offer] = await listSiteOffers(db, offerId)

  if (!offer) {
    throwAdminError(
      404,
      'Offer not found',
      'Another admin deleted it.',
      'Load the page again.',
    )
  }

  return offer
}

/** The providers whose key can pay: an unconfirmed Gemini key cannot. */
export async function listPayingKeyProviders(
  db: Pick<DbClient, 'select'>,
): Promise<SiteKeyProviderId[]> {
  return (await listSiteKeys(db))
    .filter(({ hasKey, paidTierConfirmed }) => {
      return hasKey && paidTierConfirmed !== false
    })
    .map(({ provider }) => provider)
}

/**
 * One statement for all items, in their order. It adds nothing when the offer
 * is gone, so no item is left without its offer.
 */
function insertItems(
  { db, now = new Date() }: FeatureAdminContext,
  offerId: number | SQL<number>,
  items: SiteOfferItem[],
) {
  const createdAt = sql<Date>`${Math.floor(now.getTime() / 1000)}`

  return db
    .insert(siteOfferItems)
    .select(db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: createdAt.as('created_at'),
        updatedAt: createdAt.as('updated_at'),
        offerId: siteOffers.id,
        service: sql<FreeAccessService>`json_extract(item.value, '$.service')`
          .as('service'),
        model: sql<string>`json_extract(item.value, '$.model')`.as('model'),
      })
      .from(siteOffers)
      .innerJoin(sql`json_each(${JSON.stringify(items)}) as item`, sql`true`)
      .where(eq(siteOffers.id, offerId))
      .orderBy(sql`item.key`))
}

export function toAuditOffer(
  { id, items, tools, ...offer }: Partial<SiteOffer>,
) {
  return {
    ...(id === undefined ? {} : { id }),
    ...offer,
    models: items?.map(({ model }) => model),
    tools: tools && OFFER_TOOL_KEYS.filter(key => tools[key] === true),
  }
}

async function finishChange(
  context: FeatureAdminContext,
  change: SiteOfferChange,
  offer: Omit<SiteOffer, 'id'> & { id?: number },
): Promise<void> {
  await refreshSiteSnapshot(context)

  logFeatureAccess(context, {
    action: SITE_OFFER_AUDIT_ACTION,
    flag: null,
    targetUserId: null,
    effect: null,
    expiresAt: null,
    siteOffer: { change, ...toAuditOffer(offer) },
  })
}

/** Saved closed: an admin looks at it once more before it costs money. */
export async function createSiteOffer(
  context: FeatureAdminContext,
  { items, provider, ...settings }: SiteOfferInput & {
    provider: SiteKeyProviderId
  },
): Promise<SiteOffer> {
  const { db } = context
  const now = context.now ?? new Date()
  const offer = { provider, isOpen: false, ...settings, items }
  const newestId = sql<number>`(select max(id) from ${siteOffers})`
  const after = { change: 'created', ...toAuditOffer(offer) }

  const [created] = await db.batch([
    db
      .insert(siteOffers)
      .values({
        provider,
        isOpen: false,
        ...settings,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: siteOffers.id }),
    insertItems(context, newestId, items),
    db.insert(featureAuditLog).values({
      ...buildAuditValues(context, {
        action: SITE_OFFER_AUDIT_ACTION,
        flag: null,
        targetUserId: null,
        before: null,
        after,
      }),
      after: sql`json_set(${JSON.stringify(after)}, '$.id', ${newestId})`,
    }),
  ])
  const { id } = created[0]!

  await finishChange(context, 'created', { id, ...offer })

  return { id, ...offer }
}

/** Never opens or stops the offer. */
export async function updateSiteOffer(
  context: FeatureAdminContext,
  saved: SiteOffer,
  { items, ...settings }: SiteOfferInput,
): Promise<{ isChanged: boolean }> {
  const { db } = context
  const offerId = saved.id
  const next: SiteOffer = { ...saved, ...settings, items }

  if (JSON.stringify(toAuditOffer(saved))
    === JSON.stringify(toAuditOffer(next))) {
    return { isChanged: false }
  }

  await db.batch([
    db
      .update(siteOffers)
      .set({ ...settings, updatedAt: context.now ?? new Date() })
      .where(eq(siteOffers.id, offerId)),
    db.delete(siteOfferItems).where(eq(siteOfferItems.offerId, offerId)),
    insertItems(context, offerId, items),
    buildAuditInsert(context, {
      action: SITE_OFFER_AUDIT_ACTION,
      flag: null,
      targetUserId: null,
      before: toAuditOffer(saved),
      after: { change: 'changed', ...toAuditOffer(next) },
    }),
    ...(haveLimitsChanged(saved, next)
      ? [restartLimitAlerts(db, offerId)]
      : []),
  ])

  await finishChange(context, 'changed', next)

  return { isChanged: true }
}

async function assertCanOpen(
  db: DbClient,
  offer: SiteOffer,
): Promise<void> {
  const { endsOn, id, items, provider, totalLimit } = offer

  if (endsOn !== null && endsOn < utcDateToday()) {
    throwAdminError(
      409,
      'This offer has ended',
      `Its last day was ${endsOn}.`,
      'Choose a later last day and save it, then open the offer.',
    )
  }

  if (!items.length) {
    throwAdminError(
      409,
      'This offer has no models',
      'Nothing would be free.',
      'Choose at least one model and save it.',
    )
  }

  if (
    offer.personDailyLimit === null
    || offer.networkDailyLimit === null
    || offer.siteDailyLimit === null
    || totalLimit === null
  ) {
    throwAdminError(
      409,
      'This offer has no spending limits',
      'Nothing would stop its cost.',
      'Set the four limits and save them, then open the offer.',
    )
  }

  if (await readTotalSpent(db, id) >= totalLimit) {
    throwAdminError(
      409,
      'The total of this offer is spent',
      `It has cost ${formatOfferAmount(totalLimit)}, all that it may.`,
      'Raise the total and save it, then open the offer.',
    )
  }

  if (!(await listPayingKeyProviders(db)).includes(provider)) {
    throwAdminError(
      409,
      'The site has no key that can pay for this offer',
      provider === 'google'
        ? 'A Gemini key pays only after you confirm its paid tier.'
        : 'The key of this provider is missing.',
      'Set it up on the Site keys page first.',
    )
  }
}

/** A stop works at once and always, whatever else is wrong. */
export async function setSiteOfferState(
  context: FeatureAdminContext,
  offerId: number,
  isOpen: boolean,
): Promise<{ isChanged: boolean }> {
  const { db } = context
  const saved = await requireSiteOffer(db, offerId)

  if (saved.isOpen === isOpen) {
    return { isChanged: false }
  }

  if (isOpen) {
    await assertCanOpen(db, saved)
  }

  const change = isOpen ? 'opened' : 'stopped'
  const next: SiteOffer = { ...saved, isOpen }

  await db.batch([
    db
      .update(siteOffers)
      .set({ isOpen, updatedAt: context.now ?? new Date() })
      .where(eq(siteOffers.id, offerId)),
    buildAuditInsert(context, {
      action: SITE_OFFER_AUDIT_ACTION,
      flag: null,
      targetUserId: null,
      before: toAuditOffer(saved),
      after: { change, ...toAuditOffer(next) },
    }),
  ])

  await finishChange(context, change, next)

  return { isChanged: true }
}

export async function deleteSiteOffer(
  context: FeatureAdminContext,
  offerId: number,
): Promise<void> {
  const { db } = context
  const saved = await requireSiteOffer(db, offerId)

  await db.batch([
    db.delete(siteOfferItems).where(eq(siteOfferItems.offerId, offerId)),
    db.delete(siteOffers).where(eq(siteOffers.id, offerId)),
    ...deleteSpendingOfOffer(db, offerId),
    buildAuditInsert(context, {
      action: SITE_OFFER_AUDIT_ACTION,
      flag: null,
      targetUserId: null,
      before: toAuditOffer(saved),
      after: { change: 'deleted', id: offerId, provider: saved.provider },
    }),
  ])

  await finishChange(context, 'deleted', saved)
}
