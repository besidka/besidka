import type { UIMessage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { MessageReadAloud } from '#shared/types/read-aloud.d'
import type { MessageVoiceInput } from '#shared/types/voice-input.d'
import type { ModelTool } from '#shared/types/providers.d'
import { persistedMessageRoles } from '#shared/utils/chat-message-role'
import { sql } from 'drizzle-orm'
import {
  snakeCase, text, integer, uniqueIndex, index,
} from 'drizzle-orm/sqlite-core'
import { ulid } from 'ulid'
import { users } from './auth'
import { defaultSchemaWithPublicId } from '../../utils/schema'
import { publicId } from '../../utils/custom-db-types'
import { projects } from './projects'

export const chats = snakeCase.table(
  'chats',
  {
    ...defaultSchemaWithPublicId,
    slug: text().notNull().unique().$defaultFn(() => ulid()),
    userId: integer({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: integer({ mode: 'number' }),
    title: text().default(''),
    shared: integer({ mode: 'boolean' }),
    branchedFromShareSlug: text(),
    pinnedAt: integer({ mode: 'timestamp' }),
    projectId: publicId().references(() => projects.id, { onDelete: 'set null' }),
    projectMemorySummary: text(),
    projectMemorySummaryUpdatedAt: integer({ mode: 'timestamp' }),
    memoryExtractedAt: integer({ mode: 'timestamp' }),
    memoryExtractionAttemptedAt: integer({ mode: 'timestamp' }),
    memoryExtractionFailures: integer({ mode: 'number' }),
    memoryExcluded: integer({ mode: 'boolean' }),
    googleDataAt: integer({ mode: 'timestamp' }),
    activityAt: integer({ mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  table => [
    uniqueIndex('uq_chat_user').on(table.id, table.userId),
    uniqueIndex('uq_chat_slug').on(table.id, table.slug),
    index('idx_chats_activity_at').on(table.activityAt),
    index('idx_chats_user_activity').on(table.userId, table.activityAt),
    index('idx_chats_organization')
      .on(table.organizationId, table.userId)
      .where(sql`organization_id IS NOT NULL`),
    index('idx_chats_memory_due')
      .on(table.userId, table.activityAt)
      .where(sql`memory_excluded IS NOT 1 AND (
        (project_id IS NULL AND (
          memory_extracted_at IS NULL OR memory_extracted_at < activity_at
        ))
        OR (project_id IS NOT NULL AND (
          project_memory_summary_updated_at IS NULL
          OR project_memory_summary_updated_at < activity_at
        ))
      )`),
  ],
)

export const messages = snakeCase.table(
  'messages',
  {
    ...defaultSchemaWithPublicId,
    chatId: publicId()
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    role: text({ enum: persistedMessageRoles }).notNull(),
    parts: text({ mode: 'json' })
      .notNull()
      .$type<UIMessage['parts']>()
      .default(sql`'[]'`),
    tools: text({ mode: 'json' })
      .notNull()
      .$type<ModelTool[]>()
      .default(sql`'[]'`),
    reasoning: text({ enum: ['off', 'low', 'medium', 'high'] })
      .notNull()
      .default('off'),
    usage: text({ mode: 'json' }).$type<MessageUsage>(),
    voiceInput: text({ mode: 'json' }).$type<MessageVoiceInput[]>(),
    voiceCallId: publicId(),
    readAloud: text({ mode: 'json' }).$type<MessageReadAloud>(),
    publicId: text('public_id').unique().$defaultFn(() => ulid()),
  }, table => [
    uniqueIndex('uq_message_chat').on(table.id, table.chatId),
    index('idx_messages_chat_id').on(table.chatId),
  ],
)
