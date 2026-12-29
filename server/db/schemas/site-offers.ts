import type { OfferTools } from '#shared/utils/site-offer-tools'
import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { FREE_ACCESS_SERVICES } from '#shared/utils/free-access'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import { defaultSchema } from '../../utils/schema'

/**
 * What people may use on a key of the site (BES-800). `startsOn` and `endsOn`
 * are whole days in UTC, such as `2027-01-31`, both included; null means no
 * limit on that side. An offer that is not open gives nothing, whatever its
 * dates are. `tools` is null until an admin saves the switches (BES-863), and
 * `readOfferTools` is the only way to read it. No foreign keys: the code that
 * deletes an offer deletes its items.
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
