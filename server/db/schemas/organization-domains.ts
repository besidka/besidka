import { sql } from 'drizzle-orm'
import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { ORGANIZATION_JOIN_MODES } from '#shared/utils/organization-domains'
import { defaultSchema } from '../../utils/schema'

export const ORGANIZATION_JOIN_REQUEST_STATUSES = [
  'pending',
  'canceled',
  'declined',
  'removed',
] as const

/**
 * The email domains of organizations (BES-766). Anybody can claim a domain,
 * so a claim blocks nobody: only one organization can have it verified.
 * `provenAt` is the last time the DNS record was seen, and `checkedAt` the
 * last time DNS answered at all. A domain counts only while `verifiedAt` is
 * set and `provenAt` is recent, see `server/utils/organizations/domains.ts`.
 */
export const organizationDomains = snakeCase.table(
  'organization_domains',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    domain: text().notNull(),
    token: text().notNull(),
    joinMode: text({ enum: ORGANIZATION_JOIN_MODES }).notNull(),
    verifiedAt: integer({ mode: 'timestamp' }),
    provenAt: integer({ mode: 'timestamp' }),
    checkedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_domains_organization_domain')
      .on(table.organizationId, table.domain),
    uniqueIndex('uq_organization_domains_verified_domain')
      .on(table.domain)
      .where(sql`verified_at IS NOT NULL`),
  ],
)

/**
 * People who asked to join, and people who cannot join by their address any
 * more: `declined` by an owner or admin, or `removed` from the organization.
 * Those two stay until the person accepts an invitation. No foreign key:
 * `purgeUserData` and the deletion of an organization delete the rows.
 */
export const organizationJoinRequests = snakeCase.table(
  'organization_join_requests',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    status: text({ enum: ORGANIZATION_JOIN_REQUEST_STATUSES }).notNull(),
    notifiedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_join_requests_organization_user')
      .on(table.organizationId, table.userId),
    index('idx_organization_join_requests_user').on(table.userId),
  ],
)
