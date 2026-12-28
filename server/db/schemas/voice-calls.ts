import type { VoiceCallTokenUsage } from '#shared/types/voice-chat.d'
import {
  VOICE_CALL_PROVIDER_IDS,
  VOICE_CHAT_END_REASONS,
} from '#shared/utils/voice-chat'
import { gatewayIds } from '#shared/utils/gateways'
import { sql } from 'drizzle-orm'
import {
  index, integer, real, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { publicId } from '../../utils/custom-db-types'
import { defaultSchemaWithPublicId } from '../../utils/schema'

/**
 * One row per two-way voice call (BES-702): which voice model ran, for how
 * long and what it cost. Never audio, transcript text or the session
 * description. No FK to `users` or `chats`: `purgeUserData` and the chat
 * deletion hooks delete the rows. `chatId` stays null until the first turn
 * when the call starts before the chat exists. The partial unique index
 * keeps one open call per user.
 */
export const voiceCalls = snakeCase.table(
  'voice_calls',
  {
    ...defaultSchemaWithPublicId,
    userId: integer({ mode: 'number' }).notNull(),
    organizationId: integer({ mode: 'number' }),
    chatId: publicId(),
    provider: text({ enum: VOICE_CALL_PROVIDER_IDS }).notNull(),
    gateway: text({ enum: gatewayIds }),
    model: text().notNull(),
    voice: text().notNull(),
    providerSessionId: text(),
    // Null on a call from before BES-816 and on one without a live voice
    // model, whose requests each pick a key.
    keyOwnerType: text({ enum: ['user', 'organization', 'site'] }),
    startedAt: integer({ mode: 'timestamp' }).notNull(),
    endedAt: integer({ mode: 'timestamp' }),
    activeSeconds: real().notNull().default(0),
    standbySeconds: real().notNull().default(0),
    usage: text({ mode: 'json' }).$type<VoiceCallTokenUsage>(),
    cost: real().notNull().default(0),
    endReason: text({ enum: VOICE_CHAT_END_REASONS }),
  },
  table => [
    uniqueIndex('uq_voice_calls_open_user')
      .on(table.userId)
      .where(sql`ended_at IS NULL`),
    index('idx_voice_calls_user_started').on(table.userId, table.startedAt),
    index('idx_voice_calls_organization')
      .on(table.organizationId, table.userId)
      .where(sql`organization_id IS NOT NULL`),
    index('idx_voice_calls_chat').on(table.chatId),
  ],
)
