import type { GatewayId } from '#shared/types/gateways.d'
import type {
  ArtifactConsents,
  ProviderTransferConsents,
} from '#shared/types/legal-consent.d'
import type { BackgroundTaskSettings } from '#shared/types/background-tasks.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { JevRoleSettings } from '#shared/utils/jev-policy'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type { ImageUploadFormat } from '#shared/utils/image-upload-format'
import type { ReadAloudSettings } from '#shared/types/read-aloud.d'
import type { ResearchSettings } from '#shared/types/research-custom.d'
import type { VoiceChatSettings } from '#shared/types/voice-chat.d'
import type { VoiceInputSettings } from '#shared/types/voice-input.d'
import { gatewayIds } from '#shared/utils/gateways'
import { sql } from 'drizzle-orm'
import {
  snakeCase,
  index,
  integer,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { defaultSchemaTimestamps } from '../../utils/schema'
import { users } from './auth'

export const userSettings = snakeCase.table(
  'user_settings',
  {
    ...defaultSchemaTimestamps,
    id: integer({ mode: 'number' }).primaryKey({ autoIncrement: true }),
    userId: integer({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    stepsExpanded: integer('reasoning_expanded', { mode: 'boolean' })
      .notNull()
      .default(false),
    stepsAutoHide: integer('reasoning_auto_hide', { mode: 'boolean' })
      .notNull()
      .default(true),
    defaultReasoningLevel: text().$type<ReasoningLevel>(),
    imageUploadFormat: text().$type<ImageUploadFormat>(),
    imageUploadMaxWidth: integer({ mode: 'number' }),
    imageUploadQuality: integer({ mode: 'number' }),
    allowExternalLinks: integer({ mode: 'boolean' }),
    notificationPromptState: integer({ mode: 'boolean' }),
    sidebarPinned: integer({ mode: 'boolean' }),
    favoriteModels: text({ mode: 'json' }).$type<string[]>(),
    favoriteGatewayModels: text({ mode: 'json' })
      .$type<Partial<Record<GatewayId, string[]>>>(),
    memoryEnabled: integer({ mode: 'boolean' }),
    memoryExtractionEnabled: integer({ mode: 'boolean' }),
    memoryExtractionEnabledAt: integer({ mode: 'timestamp' }),
    chatSearchEnabled: integer({ mode: 'boolean' }),
    memoryIncludeSensitive: integer({ mode: 'boolean' }),
    aboutMe: text(),
    profileMemoryModel: text(),
    profileMemoryGateway: text({ enum: gatewayIds }),
    projectMemoryModel: text(),
    projectMemoryGateway: text({ enum: gatewayIds }),
    termsAcceptedAt: integer({ mode: 'timestamp' }),
    termsVersion: text(),
    ageConfirmedAt: integer({ mode: 'timestamp' }),
    sensitiveContentConsentAt: integer({ mode: 'timestamp' }),
    sensitiveContentConsentVersion: text(),
    sensitiveContentConsentWithdrawnAt: integer({ mode: 'timestamp' }),
    providerTransferConsents: text({ mode: 'json' })
      .$type<ProviderTransferConsents>(),
    typesafeRoles: text({ mode: 'json' }).$type<JevRoleSettings>(),
    dismissedLegalNoticeIds: text({ mode: 'json' }).$type<string[]>(),
    voiceInput: text({ mode: 'json' }).$type<Partial<VoiceInputSettings>>(),
    research: text({ mode: 'json' }).$type<Partial<ResearchSettings>>(),
    voiceChat: text({ mode: 'json' }).$type<Partial<VoiceChatSettings>>(),
    artifactConsents: text({ mode: 'json' }).$type<ArtifactConsents>(),
    readAloud: text({ mode: 'json' }).$type<Partial<ReadAloudSettings>>(),
    backgroundTasks: text({ mode: 'json' })
      .$type<Partial<BackgroundTaskSettings>>(),
    colorTheme: text({ mode: 'json' }).$type<ColorThemeChoice>(),
    dismissedOfferIds: text({ mode: 'json' }).$type<number[]>(),
  },
  table => [
    uniqueIndex('uq_user_settings_user').on(table.userId),
    index('idx_user_settings_extraction_enabled')
      .on(table.userId)
      .where(sql`memory_extraction_enabled = 1`),
  ],
)
