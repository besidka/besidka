import { index, integer, snakeCase, text } from 'drizzle-orm/sqlite-core'
import { users } from './auth'
import { pushSubscriptions } from './push-subscriptions'
import { defaultSchema } from '../../utils/schema'

/**
 * A push held back because its device had Besidka on screen. Whoever deletes
 * the row shows the notice: the open page on its next presence report, or the
 * server, which sends the push when no report came (see
 * docs/push-notifications.md, "Devices in use"). A row lives for seconds.
 */
export const pushNotices = snakeCase.table(
  'push_notices',
  {
    ...defaultSchema,
    userId: integer({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: integer({ mode: 'number' })
      .notNull()
      .references(() => pushSubscriptions.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    url: text().notNull(),
  },
  table => [
    index('idx_push_notices_subscription_id').on(table.subscriptionId),
    index('idx_push_notices_user_id').on(table.userId),
  ],
)
