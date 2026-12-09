import {
  index, integer, real, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  AUTO_WEB_SEARCH_FEEDBACK_VERDICTS,
  AUTO_WEB_SEARCH_OUTCOMES,
} from '#shared/utils/auto-web-search'
import { defaultSchema } from '../../utils/schema'

/**
 * Answers to "Was skipping the search right?" under an Auto web search reply
 * (BES-548). One row per user and reply; `chatId` is the internal
 * `chats.id`. No FK to `users` or `chats`:
 * `purgeUserData` and the chat deletion hooks delete the rows. Never holds
 * message text.
 */
export const autoWebSearchFeedback = snakeCase.table(
  'auto_web_search_feedback',
  {
    ...defaultSchema,
    userId: integer({ mode: 'number' }).notNull(),
    chatId: text().notNull(),
    messageId: text().notNull(),
    verdict: text({ enum: AUTO_WEB_SEARCH_FEEDBACK_VERDICTS }).notNull(),
    outcome: text({ enum: AUTO_WEB_SEARCH_OUTCOMES }).notNull(),
    searched: text().notNull(),
    score: real(),
    provider: text(),
    model: text(),
    searchProvider: text(),
  },
  table => [
    uniqueIndex('uq_auto_web_search_feedback_user_message')
      .on(table.userId, table.messageId),
    index('idx_auto_web_search_feedback_chat')
      .on(table.userId, table.chatId),
    index('idx_auto_web_search_feedback_created').on(table.createdAt),
  ],
)
