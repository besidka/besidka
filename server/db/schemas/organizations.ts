import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { ORGANIZATION_ROLES } from '#shared/utils/organizations'
import { defaultSchema } from '../../utils/schema'

export const ORGANIZATION_INVITATION_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'canceled',
] as const

/**
 * The tables of the Better Auth organization plugin (BES-759). No foreign
 * key to `users` or between the tables, so a rebuild of a parent table can
 * never empty them: the plugin deletes the members and invitations of an
 * organization, and `purgeUserData` the ones of a deleted account. `seats`
 * is set by the site admin; null means the default number.
 */
export const organizations = snakeCase.table(
  'organizations',
  {
    ...defaultSchema,
    name: text().notNull(),
    slug: text().notNull(),
    logo: text(),
    metadata: text(),
    seats: integer({ mode: 'number' }),
  },
  table => [uniqueIndex('uq_organizations_slug').on(table.slug)],
)

export const organizationMembers = snakeCase.table(
  'organization_members',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    role: text({ enum: ORGANIZATION_ROLES }).notNull(),
  },
  table => [
    uniqueIndex('uq_organization_members_organization_user')
      .on(table.organizationId, table.userId),
    index('idx_organization_members_user').on(table.userId),
  ],
)

export const organizationInvitations = snakeCase.table(
  'organization_invitations',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    email: text().notNull(),
    role: text({ enum: ORGANIZATION_ROLES }).notNull(),
    status: text({ enum: ORGANIZATION_INVITATION_STATUSES }).notNull(),
    expiresAt: integer({ mode: 'timestamp' }).notNull(),
    inviterId: integer({ mode: 'number' }).notNull(),
  },
  table => [
    index('idx_organization_invitations_organization')
      .on(table.organizationId, table.status),
    index('idx_organization_invitations_email').on(table.email),
    index('idx_organization_invitations_inviter').on(table.inviterId),
  ],
)
