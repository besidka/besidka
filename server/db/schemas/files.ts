import {
  snakeCase, text, integer, real, uniqueIndex, index,
} from 'drizzle-orm/sqlite-core'
import { GOOGLE_EXTERNAL_SOURCES } from '#shared/utils/google-data-policy'
import { sql } from 'drizzle-orm'
import { users } from './auth'
import { publicId } from '../../utils/custom-db-types'
import { defaultSchemaWithPublicId } from '../../utils/schema'
import { messages } from './chats'

/**
 * `heldByProjectId` is set for a file of a project whose files belong to the
 * organization (BES-823). Such a file is in nobody's library: the filters in
 * `server/utils/spaces/filters.ts` leave it out, and `userId` is only the
 * owner of the project at the moment. No foreign key and no cascade.
 */
export const files = snakeCase.table(
  'files',
  {
    ...defaultSchemaWithPublicId,
    userId: integer({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: integer({ mode: 'number' }),
    storageKey: text().notNull().unique(),
    name: text().notNull(),
    size: integer({ mode: 'number' }).notNull(),
    type: text().notNull(),
    source: text({ enum: ['upload', 'assistant', 'connector', 'avatar'] })
      .notNull()
      .default('upload'),
    expiresAt: integer({ mode: 'timestamp' }),
    originMessageId: integer({ mode: 'number' })
      .references(() => messages.id, { onDelete: 'set null' }),
    originProvider: text(),
    originModel: text(),
    generationCost: real(),
    textStatus: text({
      enum: ['ready', 'empty', 'failed', 'too_large'],
    }),
    textBytes: integer({ mode: 'number' }),
    textVersion: integer({ mode: 'number' }),
    textOmittedMedia: integer({ mode: 'number' }),
    textOmittedCharts: integer({ mode: 'number' }),
    externalSource: text({ enum: GOOGLE_EXTERNAL_SOURCES }),
    externalId: text(),
    externalModifiedAt: integer({ mode: 'timestamp' }),
    driveCopyId: text(),
    googleDerivedAt: integer({ mode: 'timestamp' }),
    heldByProjectId: publicId(),
  },
  table => [
    uniqueIndex('uq_file_user').on(table.id, table.userId),
    uniqueIndex('uq_file_storageKey').on(table.storageKey),
    index('idx_files_expires_at').on(table.expiresAt),
    index('idx_files_user_id').on(table.userId),
    index('idx_files_organization')
      .on(table.organizationId, table.userId)
      .where(sql`organization_id IS NOT NULL`),
    index('idx_files_user_external')
      .on(table.userId, table.externalSource, table.externalId)
      .where(sql`external_source IS NOT NULL`),
    index('idx_files_held_by_project')
      .on(table.heldByProjectId)
      .where(sql`held_by_project_id IS NOT NULL`),
  ],
)
