import {
  snakeCase, text, integer, uniqueIndex, index,
} from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import { knowledgeModes } from '#shared/utils/project-knowledge-policy'
import {
  PROJECT_AUDIENCES,
  PROJECT_SHARE_ROLES,
} from '#shared/utils/project-sharing'
import { users } from './auth'
import { publicId } from '../../utils/custom-db-types'
import { defaultSchema, defaultSchemaWithPublicId } from '../../utils/schema'

function projectMemoryStatus() {
  return text({
    enum: [
      'idle',
      'stale',
      'refreshing',
      'ready',
      'failed',
      'unavailable',
      'disabled',
    ],
  })
    .notNull()
    .default('idle')
}

/**
 * `audience` is who else can open a project of an organization (BES-818):
 * null for nobody, `people` for the rows of `project_members`, `organization`
 * for every member with `everyoneRole`. Only `server/utils/projects/access.ts`
 * reads it, together with the membership and the switch of the organization.
 * `instructionsVersion` counts the changes of the instructions, null is zero.
 * `filesGivenAt` is when the files of the project became the organization's
 * (BES-823). It is set with the first sharing and never cleared.
 * `knowledgeStorageUserId` is the person whose folder in R2 holds the text of
 * the files, null for `userId`. A new owner does not move the objects.
 */
export const projects = snakeCase.table(
  'projects',
  {
    ...defaultSchemaWithPublicId,
    userId: integer({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: integer({ mode: 'number' }),
    name: text().notNull(),
    instructions: text(),
    instructionsVersion: integer({ mode: 'number' }),
    instructionsUpdatedAt: integer({ mode: 'timestamp' }),
    instructionsUpdatedBy: integer({ mode: 'number' }),
    audience: text({ enum: PROJECT_AUDIENCES }),
    everyoneRole: text({ enum: PROJECT_SHARE_ROLES }),
    filesGivenAt: integer({ mode: 'timestamp' }),
    memory: text(),
    memoryStatus: projectMemoryStatus(),
    memoryUpdatedAt: integer({ mode: 'timestamp' }),
    memoryDirtyAt: integer({ mode: 'timestamp' }),
    memoryProvider: text(),
    memoryModel: text(),
    memoryError: text(),
    useAccountMemory: integer({ mode: 'boolean' }),
    memoryMigratedAt: integer({ mode: 'timestamp' }),
    memoryAutoUpdate: text({ enum: ['on', 'off'] }),
    memoryAutoUpdateEnabledAt: integer({ mode: 'timestamp' }),
    knowledgeMode: text({ enum: knowledgeModes }),
    knowledgeVersion: integer({ mode: 'number' }),
    knowledgePackVersion: integer({ mode: 'number' }),
    knowledgeStorageUserId: integer({ mode: 'number' }),
    pinnedAt: integer({ mode: 'timestamp' }),
    archivedAt: integer({ mode: 'timestamp' }),
    activityAt: integer({ mode: 'timestamp' })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  table => [
    uniqueIndex('uq_project_user').on(table.id, table.userId),
    index('idx_projects_activity_at').on(table.activityAt),
    index('idx_projects_organization')
      .on(table.organizationId, table.userId)
      .where(sql`organization_id IS NOT NULL`),
    index('idx_projects_audience')
      .on(table.organizationId, table.audience)
      .where(sql`audience IS NOT NULL`),
    index('idx_projects_auto_update_on')
      .on(table.userId)
      .where(sql`memory_auto_update = 'on'`),
  ],
)

/**
 * The people of a shared project, without its owner (BES-818). No foreign key
 * and no cascade: a change of the sharing, a deleted project, a member who
 * leaves, `purgeUserData` and the sweep of deleted organizations delete the
 * rows. A row alone opens nothing, see `server/utils/projects/access.ts`.
 */
export const projectMembers = snakeCase.table(
  'project_members',
  {
    ...defaultSchema,
    projectId: publicId().notNull(),
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    role: text({ enum: PROJECT_SHARE_ROLES }).notNull(),
    addedBy: integer({ mode: 'number' }),
  },
  table => [
    uniqueIndex('uq_project_members_project_user')
      .on(table.projectId, table.userId),
    index('idx_project_members_user').on(table.userId, table.organizationId),
    index('idx_project_members_organization').on(table.organizationId),
  ],
)

/**
 * What a person who does not own a shared project has of their own in it:
 * their pin, their last activity, and the settings and state of their private
 * notes (BES-824). So a pin never shows for a colleague and the order of a
 * list never tells when somebody else wrote. The owner keeps all of it in the
 * columns of the same names of the project. No foreign key, deleted like
 * `project_members`. The notes themselves are in `memory_entries`.
 */
export const projectStates = snakeCase.table(
  'project_states',
  {
    ...defaultSchema,
    projectId: publicId().notNull(),
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    pinnedAt: integer({ mode: 'timestamp' }),
    activityAt: integer({ mode: 'timestamp' }),
    memoryStatus: projectMemoryStatus(),
    memoryUpdatedAt: integer({ mode: 'timestamp' }),
    memoryDirtyAt: integer({ mode: 'timestamp' }),
    memoryProvider: text(),
    memoryModel: text(),
    memoryError: text(),
    useAccountMemory: integer({ mode: 'boolean' }),
    memoryAutoUpdate: text({ enum: ['on', 'off'] }),
    memoryAutoUpdateEnabledAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_project_states_project_user')
      .on(table.projectId, table.userId),
    index('idx_project_states_user').on(table.userId, table.organizationId),
    index('idx_project_states_organization').on(table.organizationId),
    index('idx_project_states_auto_update_on')
      .on(table.userId)
      .where(sql`memory_auto_update = 'on'`),
  ],
)

/**
 * The shared memory of a project of an organization (BES-824): what people
 * added to it by hand, for everybody who can open the project. It is a table
 * of its own, so nothing that writes private memory from chats can reach it.
 * An entry belongs to the organization and stays when its author leaves.
 * `addedBy` and `updatedBy` are 0 once that account is deleted. No foreign
 * key: a deleted project and the sweep of deleted organizations delete the
 * rows.
 */
export const projectMemoryEntries = snakeCase.table(
  'project_memory_entries',
  {
    ...defaultSchemaWithPublicId,
    projectId: publicId().notNull(),
    organizationId: integer({ mode: 'number' }).notNull(),
    title: text().notNull(),
    body: text().notNull(),
    addedBy: integer({ mode: 'number' }).notNull(),
    updatedBy: integer({ mode: 'number' }).notNull(),
  },
  table => [
    index('idx_project_memory_entries_project').on(table.projectId),
    index('idx_project_memory_entries_organization').on(table.organizationId),
  ],
)
