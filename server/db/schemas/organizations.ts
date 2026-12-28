import {
  index, integer, real, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { FORCED_COLOR_MODES } from '#shared/utils/color-themes'
import type {
  OrganizationFeatureRules,
} from '#shared/utils/organization-features'
import type {
  OrganizationProviderRules,
} from '#shared/utils/organization-models'
import {
  ORGANIZATION_HIGHEST_PRICES,
} from '#shared/utils/organization-models'
import {
  ORGANIZATION_CONNECTOR_RULES,
} from '#shared/utils/organization-connectors'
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
 * `allowsMemberKeys` is unknown to the plugin; null means no (BES-762). So is
 * `allowsSiteKeys`, for the keys of the site; null means no (BES-800). So
 * are `featureRules` and `allowedModels` (BES-763): null means no rule and
 * every model. `providerRules` and `highestModelPrice` are the same kind of
 * choice (BES-848): null hides no provider and allows any price. Read them
 * through `server/utils/organizations/policy.ts`.
 * `siteFeatureRules` and `suspendedAt` belong to the site admin (BES-764):
 * null means that nothing is blocked and that the organization is active.
 * `memberMonthlyLimit` is in USD, null for no limit (BES-765). A member with
 * `hasOwnMonthlyLimit` has `monthlyLimit` instead, where null is no limit.
 * `connectorRule` is null for the default, only listed connectors (BES-817).
 * `connectorRequestsOff` is null while members can ask for connectors, and
 * `connectorRequestsEmailedAt` is the time of the last email about them
 * (BES-821).
 * `colorTheme` is null for the Besidka colors, and `memberColorsOff` is null
 * while members can use their own (BES-839). `colorMode` is null while the
 * organization has both light and dark (BES-840).
 * `storageLimitBytes` is set by the site admin, null for the default (BES-823).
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
    storageLimitBytes: integer({ mode: 'number' }),
    allowsMemberKeys: integer({ mode: 'boolean' }),
    allowsSiteKeys: integer({ mode: 'boolean' }),
    featureRules: text({ mode: 'json' }).$type<OrganizationFeatureRules>(),
    allowedModels: text({ mode: 'json' }).$type<string[]>(),
    providerRules: text({ mode: 'json' }).$type<OrganizationProviderRules>(),
    highestModelPrice: text({ enum: ORGANIZATION_HIGHEST_PRICES }),
    siteFeatureRules: text({ mode: 'json' })
      .$type<OrganizationFeatureRules>(),
    suspendedAt: integer({ mode: 'timestamp' }),
    memberMonthlyLimit: real(),
    connectorRule: text({ enum: ORGANIZATION_CONNECTOR_RULES }),
    connectorRequestsOff: integer({ mode: 'boolean' }),
    connectorRequestsEmailedAt: integer({ mode: 'timestamp' }),
    colorTheme: text({ mode: 'json' }).$type<ColorThemeChoice>(),
    memberColorsOff: integer({ mode: 'boolean' }),
    colorMode: text({ enum: FORCED_COLOR_MODES }),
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
    hasOwnMonthlyLimit: integer({ mode: 'boolean' }),
    monthlyLimit: real(),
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

/**
 * One row for each invitation email, so the daily limits hold for requests
 * that arrive together (BES-760). It keeps a hash of the address, and the
 * hourly sweep deletes the row after a day.
 */
export const organizationInvitationEmails = snakeCase.table(
  'organization_invitation_emails',
  {
    ...defaultSchema,
    recipientHash: text().notNull(),
    senderId: integer({ mode: 'number' }).notNull(),
  },
  table => [
    index('idx_organization_invitation_emails_recipient')
      .on(table.recipientHash, table.createdAt),
    index('idx_organization_invitation_emails_sender')
      .on(table.senderId, table.createdAt),
  ],
)
