import type { UIMessage } from 'ai'
import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  snakeCase,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { ulid } from 'ulid'
import { persistedMessageRoles } from '#shared/utils/chat-message-role'
import {
  SPACE_ITEM_KINDS,
  SPACE_SHARE_AUDIENCES,
  SPACE_SHARE_KINDS,
} from '#shared/utils/space-sharing'
import { publicId } from '../../utils/custom-db-types'
import { defaultSchema, defaultSchemaWithPublicId } from '../../utils/schema'
import { chats } from './chats'
import { documents } from './documents'
import { files } from './files'
import { projects } from './projects'

/**
 * What a member shares inside an organization (BES-825). Not a public link:
 * `server/utils/space-shares/access.ts` alone decides who can open a row.
 * `projectId` is set only for the audience `project`. `snapshotId` names the
 * copy that readers see, and null opens nothing. `googleOptInAt` is set when
 * that copy holds Google data, and is when the author confirmed it. No
 * foreign key to the organization, like `project_members`.
 *
 * `kind` says which one is shared (BES-826): `chatId`, or `artifactId` with
 * the `version` that readers see, or `documentId`, which is one revision of
 * the document `documentRootId`. An artifact and a document have no copy, so
 * their `snapshotId` only says that the row is complete. The number of a
 * deleted document can be used again, so its share goes with it by a foreign
 * key.
 */
export const spaceShares = snakeCase.table(
  'space_shares',
  {
    ...defaultSchemaWithPublicId,
    slug: text().notNull().$defaultFn(() => ulid()),
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    kind: text({ enum: SPACE_SHARE_KINDS }).notNull(),
    chatId: publicId().references(() => chats.id, { onDelete: 'cascade' }),
    audience: text({ enum: SPACE_SHARE_AUDIENCES }).notNull(),
    projectId: publicId()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text().notNull().default(''),
    showFiles: integer({ mode: 'boolean' }).notNull().default(false),
    snapshotId: text(),
    sharedAt: integer({ mode: 'timestamp' }),
    googleOptInAt: integer({ mode: 'timestamp' }),
    artifactId: integer({ mode: 'number' }),
    version: integer({ mode: 'number' }),
    documentRootId: publicId(),
    documentId: publicId()
      .references(() => documents.id, { onDelete: 'cascade' }),
  },
  table => [
    uniqueIndex('uq_space_shares_slug').on(table.slug),
    uniqueIndex('uq_space_shares_chat').on(table.chatId),
    uniqueIndex('uq_space_shares_artifact').on(table.artifactId),
    uniqueIndex('uq_space_shares_document').on(table.documentRootId),
    index('idx_space_shares_organization')
      .on(table.organizationId, table.sharedAt),
    index('idx_space_shares_user').on(table.userId, table.organizationId),
    index('idx_space_shares_project')
      .on(table.projectId)
      .where(sql`project_id IS NOT NULL`),
  ],
)

/** The chosen people of a share. A row alone opens nothing. */
export const spaceSharePeople = snakeCase.table(
  'space_share_people',
  {
    ...defaultSchema,
    shareId: publicId()
      .notNull()
      .references(() => spaceShares.id, { onDelete: 'cascade' }),
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
  },
  table => [
    uniqueIndex('uq_space_share_people_share_user')
      .on(table.shareId, table.userId),
    index('idx_space_share_people_user').on(table.userId, table.organizationId),
  ],
)

/**
 * The messages of a shared chat, copied when its author shared or updated it.
 * A copy and not a date, because a reply can change in place later. Tool
 * steps and what a public link hides are never in here. Rows with another
 * `snapshotId` than the share belong to an update that did not finish.
 */
export const spaceShareMessages = snakeCase.table(
  'space_share_messages',
  {
    ...defaultSchema,
    shareId: publicId()
      .notNull()
      .references(() => spaceShares.id, { onDelete: 'cascade' }),
    snapshotId: text().notNull(),
    position: integer({ mode: 'number' }).notNull(),
    messageId: text().notNull(),
    role: text({ enum: persistedMessageRoles }).notNull(),
    parts: text({ mode: 'json' }).notNull().$type<UIMessage['parts']>(),
    reasoning: text({ enum: ['off', 'low', 'medium', 'high'] }).notNull(),
  },
  table => [
    uniqueIndex('uq_space_share_messages_position')
      .on(table.shareId, table.snapshotId, table.position),
  ],
)

/** The files that a copy shows. Readers get them only with `showFiles`. */
export const spaceShareFiles = snakeCase.table(
  'space_share_files',
  {
    ...defaultSchema,
    shareId: publicId()
      .notNull()
      .references(() => spaceShares.id, { onDelete: 'cascade' }),
    snapshotId: text().notNull(),
    fileId: publicId()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
  },
  table => [
    uniqueIndex('uq_space_share_files_file')
      .on(table.shareId, table.snapshotId, table.fileId),
    index('idx_space_share_files_file').on(table.fileId),
  ],
)

/**
 * An artifact or a document that somebody added to a shared project
 * (BES-826). It is a copy that belongs to the organization: its content is a
 * file that the project holds (`files.held_by_project_id`), so it stays when
 * the person who added it leaves. `specFileId` is the source of a document,
 * for the preview and for private copies. `sourceKey` names the original,
 * see `isMadeFrom`. It never holds the number of a document, because the next
 * document gets the number of a deleted one. `sourceArtifactId` closes the
 * copy when the site takes the original down. `takedownAt` keeps it closed
 * after the original is deleted. The id is never used twice, because the saved
 * progress of its readers is kept under it, see `toItemStorageId`.
 */
export const projectItems = snakeCase.table(
  'project_items',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    projectId: publicId()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: text({ enum: SPACE_ITEM_KINDS }).notNull(),
    /** `ArtifactKind` or `DocumentFormat`. */
    format: text().notNull(),
    title: text().notNull(),
    revision: integer({ mode: 'number' }).notNull().default(1),
    fileId: publicId().notNull(),
    specFileId: publicId(),
    aiGenerated: integer({ mode: 'boolean' }).notNull().default(false),
    sourceKey: text().notNull(),
    sourceArtifactId: integer({ mode: 'number' }),
    takedownAt: integer({ mode: 'timestamp' }),
    addedBy: integer({ mode: 'number' }),
    changedBy: integer({ mode: 'number' }),
  },
  table => [
    index('idx_project_items_project').on(table.projectId, table.updatedAt),
    index('idx_project_items_file').on(table.fileId),
    index('idx_project_items_spec_file').on(table.specFileId),
    index('idx_project_items_source')
      .on(table.organizationId, table.sourceKey),
    index('idx_project_items_source_artifact').on(table.sourceArtifactId),
    index('idx_project_items_added_by').on(table.addedBy),
    index('idx_project_items_changed_by').on(table.changedBy),
  ],
)
