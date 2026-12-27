import { sql } from 'drizzle-orm'
import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { publicId } from '../../utils/custom-db-types'
import { defaultSchema } from '../../utils/schema'

/**
 * The copies of skills in the Anthropic workspaces of organizations (BES-794).
 * The copy that a person's own key made stays on their `skills` row. A row
 * with `releasedAt` is a copy that must go: it is never used again, and the
 * hourly sweep deletes it at Anthropic. `userId` becomes null when that person
 * deletes their account before the copy is gone. No foreign key and no
 * cascade: see section 7 of `docs/skills.md` for what deletes the rows.
 */
export const skillOrganizationCopies = snakeCase.table(
  'skill_organization_copies',
  {
    ...defaultSchema,
    skillId: publicId().notNull(),
    userId: integer({ mode: 'number' }),
    organizationId: integer({ mode: 'number' }).notNull(),
    providerSkillId: text().notNull(),
    providerSkillVersion: text().notNull(),
    providerUploadedName: text().notNull(),
    releasedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_skill_organization_copies_live')
      .on(table.skillId, table.organizationId)
      .where(sql`${table.releasedAt} is null`),
    index('idx_skill_organization_copies_organization')
      .on(table.organizationId, table.userId),
    index('idx_skill_organization_copies_user').on(table.userId),
    index('idx_skill_organization_copies_released')
      .on(table.releasedAt, table.updatedAt),
  ],
)
