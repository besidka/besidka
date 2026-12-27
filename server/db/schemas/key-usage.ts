import {
  index, integer, real, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  KEY_USAGE_FEATURES,
  KEY_USAGE_PAYERS,
} from '#shared/utils/key-usage'
import { defaultSchema } from '../../utils/schema'

/**
 * What requests on a key that somebody else pays for have cost (BES-765):
 * one row for a person, a day, a feature and a model. It holds numbers only:
 * no chat, no title, no text and no time finer than a day. It does not come
 * from the messages, so deleting a chat does not lower a total. `cost` is in
 * USD; `unpricedRequests` counts the requests without a known price.
 * `userId` 0 holds the numbers of deleted accounts. No foreign key and no
 * cascade. Only `server/utils/keys/usage.ts` writes it.
 */
export const keyUsageDaily = snakeCase.table(
  'key_usage_daily',
  {
    ...defaultSchema,
    payerType: text({ enum: KEY_USAGE_PAYERS }).notNull(),
    payerId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    day: text().notNull(),
    feature: text({ enum: KEY_USAGE_FEATURES }).notNull(),
    provider: text().notNull(),
    model: text().notNull(),
    requests: integer({ mode: 'number' }).notNull(),
    inputTokens: integer({ mode: 'number' }).notNull(),
    outputTokens: integer({ mode: 'number' }).notNull(),
    cost: real().notNull(),
    estimatedRequests: integer({ mode: 'number' }).notNull(),
    unpricedRequests: integer({ mode: 'number' }).notNull(),
  },
  table => [
    uniqueIndex('uq_key_usage_daily_payer_user_day').on(
      table.payerType,
      table.payerId,
      table.userId,
      table.day,
      table.feature,
      table.provider,
      table.model,
    ),
    index('idx_key_usage_daily_payer_day')
      .on(table.payerType, table.payerId, table.day),
    index('idx_key_usage_daily_user').on(table.userId),
    index('idx_key_usage_daily_day').on(table.day),
  ],
)
