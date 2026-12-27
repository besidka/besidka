import type { DocumentStats } from '#shared/utils/documents'
import {
  DOCUMENT_CREATED_VIA,
  DOCUMENT_FORMATS,
  DOCUMENT_RENDERED_BY,
  DOCUMENT_STATUSES,
} from '#shared/utils/documents'
import { sql } from 'drizzle-orm'
import {
  snakeCase, text, integer, index, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { defaultSchemaWithPublicId } from '../../utils/schema'
import { publicId } from '../../utils/custom-db-types'

export const documents = snakeCase.table(
  'documents',
  {
    ...defaultSchemaWithPublicId,
    userId: integer({ mode: 'number' }).notNull(),
    organizationId: integer({ mode: 'number' }),
    originChatId: publicId(),
    originMessageId: integer({ mode: 'number' }),
    originMessagePublicId: text(),
    format: text({ enum: DOCUMENT_FORMATS }).notNull(),
    title: text(),
    specR2Key: text('spec_r2_key'),
    specVersion: integer({ mode: 'number' }),
    specBytes: integer({ mode: 'number' }),
    stats: text({ mode: 'json' }).$type<DocumentStats>(),
    status: text({ enum: DOCUMENT_STATUSES }).notNull(),
    renderLeaseUntil: integer({ mode: 'timestamp' }),
    renderAttempts: integer({ mode: 'number' })
      .notNull()
      .$defaultFn(() => 0),
    fileId: publicId(),
    renderedBy: text({ enum: DOCUMENT_RENDERED_BY }),
    errorCode: text(),
    createdVia: text({ enum: DOCUMENT_CREATED_VIA }).notNull(),
    aiGenerated: integer({ mode: 'boolean' }),
    originProvider: text(),
    originModel: text(),
    googleDerivedAt: integer({ mode: 'timestamp' }),
    rootDocumentId: publicId(),
    revision: integer({ mode: 'number' }),
  },
  table => [
    index('idx_documents_user_updated').on(table.userId, table.updatedAt),
    index('idx_documents_organization')
      .on(table.organizationId, table.userId)
      .where(sql`organization_id IS NOT NULL`),
    index('idx_documents_chat').on(table.originChatId),
    index('idx_documents_file').on(table.fileId),
    index('idx_documents_user_root').on(table.userId, table.rootDocumentId),
    uniqueIndex('uq_documents_root_revision')
      .on(table.rootDocumentId, table.revision),
  ],
)
