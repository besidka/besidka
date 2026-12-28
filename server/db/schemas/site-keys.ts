import {
  integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import { defaultSchema } from '../../utils/schema'

/**
 * The provider, search and gateway keys of the whole site (BES-799), one per
 * provider. The host of the site pays for them. Only `server/utils/keys/`
 * reads the key values. Every change adds a row to `feature_audit_log`.
 */
export const siteKeys = snakeCase.table(
  'site_keys',
  {
    ...defaultSchema,
    provider: text({ enum: SITE_KEY_PROVIDERS }).notNull(),
    apiKey: text().notNull(),
    paidTierConfirmedAt: integer({ mode: 'timestamp' }),
    /**
     * New with every saved key and made of chance alone, so that a statement
     * about a key counts only for the key that the page showed. Null for a key
     * from before BES-800.
     */
    version: text(),
  },
  table => [
    uniqueIndex('uq_site_keys_provider').on(table.provider),
  ],
)
