import { sql } from 'drizzle-orm'
import {
  snakeCase, text, integer, real, uniqueIndex, index,
} from 'drizzle-orm/sqlite-core'
import {
  BACKGROUND_RUN_REASONS,
  BACKGROUND_RUN_STATUSES,
} from '#shared/utils/background-tasks'
import { chats } from './chats'
import { defaultSchemaWithPublicId } from '../../utils/schema'
import { publicId } from '../../utils/custom-db-types'

/**
 * The background part of a chat reply (BES-418): one row for each time a
 * long tool task goes on without its page. `source_run_id` is unique, and
 * Stop writes a `stopped` row for its run first, so a Stop and a closed page
 * at the same moment can never start work that nobody wants.
 */
export const chatBackgroundRuns = snakeCase.table(
  'chat_background_runs',
  {
    ...defaultSchemaWithPublicId,
    chatId: publicId()
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    userId: integer({ mode: 'number' }).notNull(),
    /** The run of the page that this row follows, or that Stop ended. */
    sourceRunId: text().notNull(),
    /** The assistant message. Null on a row that only records a Stop. */
    messageId: text(),
    origin: text({ enum: ['disconnect', 'round-end', 'stop'] }).notNull(),
    status: text({ enum: BACKGROUND_RUN_STATUSES }).notNull(),
    reason: text({ enum: BACKGROUND_RUN_REASONS }),
    error: text(),
    /** The last round of the reply that started. */
    round: integer({ mode: 'number' }).notNull(),
    /** Rounds that this run started itself. */
    roundsRun: integer({ mode: 'number' }).notNull(),
    /** The generation run of the last round, which Stop ends. */
    currentRunId: text(),
    costLimitUsd: real().notNull(),
    /** Null when the price of the model is not known. */
    startCostUsd: real(),
    appOrigin: text(),
    timeZone: text(),
    workflowInstanceId: text(),
    stepTokenHash: text(),
    readyAt: integer({ mode: 'timestamp' }),
    endedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_chat_background_runs_source_run').on(table.sourceRunId),
    uniqueIndex('uq_chat_background_runs_chat_active')
      .on(table.chatId)
      .where(sql`status in ('handover', 'waiting', 'running')`),
    index('idx_chat_background_runs_status_created')
      .on(table.status, table.createdAt),
    index('idx_chat_background_runs_user').on(table.userId),
    index('idx_chat_background_runs_chat_created')
      .on(table.chatId, table.createdAt),
  ],
)
