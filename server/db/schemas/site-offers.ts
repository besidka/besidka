import type { OfferTools } from '#shared/utils/site-offer-tools'
import {
  index, integer, real, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { FREE_ACCESS_SERVICES } from '#shared/utils/free-access'
import { KEY_USAGE_FEATURES } from '#shared/utils/key-usage'
import { SITE_USAGE_MARK_KINDS } from '#shared/utils/free-access-limits'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import { defaultSchema } from '../../utils/schema'

/**
 * What people may use on a key of the site (BES-800). `startsOn` and `endsOn`
 * are whole days in UTC, such as `2027-01-31`, both included; null means no
 * limit on that side. An offer that is not open gives nothing, whatever its
 * dates are. `tools` is null until an admin saves the switches (BES-863), and
 * `readOfferTools` is the only way to read it. The limits are in USD (BES-802,
 * BES-803); an offer without all four pays for nothing. An account younger
 * than `minimumAccountAgeDays` gets nothing, and null lets a new one in at
 * once. `showsBanner` (BES-805) announces the offer above the chats, and null
 * means no. No foreign keys: the code that deletes an offer deletes its items
 * and its spending.
 */
export const siteOffers = snakeCase.table(
  'site_offers',
  {
    ...defaultSchema,
    provider: text({ enum: SITE_KEY_PROVIDERS }).notNull(),
    isOpen: integer({ mode: 'boolean' }).notNull(),
    startsOn: text(),
    endsOn: text(),
    tools: text({ mode: 'json' }).$type<OfferTools>(),
    personDailyLimit: real(),
    siteDailyLimit: real(),
    totalLimit: real(),
    networkDailyLimit: real(),
    minimumAccountAgeDays: integer({ mode: 'number' }),
    showsBanner: integer({ mode: 'boolean' }),
  },
  table => [
    index('idx_site_offers_provider').on(table.provider),
  ],
)

/**
 * One thing that an offer opens: a service with the exact id of the model that
 * the provider gets, or an empty string for a search.
 */
export const siteOfferItems = snakeCase.table(
  'site_offer_items',
  {
    ...defaultSchema,
    offerId: integer({ mode: 'number' }).notNull(),
    service: text({ enum: FREE_ACCESS_SERVICES }).notNull(),
    model: text().notNull(),
  },
  table => [
    uniqueIndex('uq_site_offer_items_offer_service_model')
      .on(table.offerId, table.service, table.model),
  ],
)

/**
 * What an offer has cost: one row for each day in UTC, and one with the period
 * `total` (BES-802). It holds no person, so deleting an account changes
 * nothing here. `alertedAt` is when the owner got the email about 80%. Only
 * `server/utils/site/spending.ts` writes it.
 */
export const siteOfferSpending = snakeCase.table(
  'site_offer_spending',
  {
    ...defaultSchema,
    offerId: integer({ mode: 'number' }).notNull(),
    period: text().notNull(),
    cost: real().notNull(),
    alertedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_site_offer_spending_offer_period')
      .on(table.offerId, table.period),
  ],
)

/**
 * What the people behind one IP address, or with one mailbox, used of an offer
 * today (BES-803), and which models a limit refused to a person today (BES-804,
 * `cost` is then what the request needed). `mark` is a keyed hash that changes
 * every day, so nobody can read the address in it or follow it to another day,
 * and no row names a person. It has no foreign key on purpose: an account that
 * is deleted and created again on the same day must meet its row again. The
 * hourly sweep deletes the rows of the days before. Only
 * `server/utils/site/spending.ts` writes it.
 */
export const siteUsageMarks = snakeCase.table(
  'site_usage_marks',
  {
    ...defaultSchema,
    offerId: integer({ mode: 'number' }).notNull(),
    day: text().notNull(),
    kind: text({ enum: SITE_USAGE_MARK_KINDS }).notNull(),
    mark: text().notNull(),
    cost: real().notNull(),
  },
  table => [
    uniqueIndex('uq_site_usage_marks_offer_day_kind_mark')
      .on(table.offerId, table.day, table.kind, table.mark),
    index('idx_site_usage_marks_day').on(table.day),
  ],
)

/**
 * The most that a running request on a key of the site can cost (BES-802). The
 * row goes away when the request ends and its real cost is known. An hourly
 * job books the ones that nobody ended, for example after a crash.
 */
export const siteUsageReservations = snakeCase.table(
  'site_usage_reservations',
  {
    ...defaultSchema,
    offerId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    day: text().notNull(),
    feature: text({ enum: KEY_USAGE_FEATURES }).notNull(),
    provider: text().notNull(),
    model: text().notNull(),
    cost: real().notNull(),
    expiresAt: integer({ mode: 'timestamp' }).notNull(),
    networkMark: text(),
    mailboxMark: text(),
  },
  table => [
    index('idx_site_usage_reservations_offer').on(table.offerId),
    index('idx_site_usage_reservations_user').on(table.userId),
    index('idx_site_usage_reservations_expires').on(table.expiresAt),
  ],
)
