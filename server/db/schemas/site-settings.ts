import { snakeCase, text } from 'drizzle-orm/sqlite-core'
import { defaultSchemaTimestamps } from '../../utils/schema'

/**
 * Settings of the whole site, one row per setting. No row means that the value
 * in the code applies. Every change adds a row to `feature_audit_log`.
 */
export const siteSettings = snakeCase.table(
  'site_settings',
  {
    key: text().primaryKey(),
    value: text({ mode: 'json' }).$type<unknown>().notNull(),
    ...defaultSchemaTimestamps,
  },
)
