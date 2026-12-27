import {
  integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { defaultSchema } from '../../utils/schema'

/**
 * The identity provider of an organization (BES-767), read by the SSO plugin
 * of Better Auth. `oidcConfig` holds the client secret and is encrypted.
 * `domain` and `domainVerified` are copies for the plugin, written from
 * `organization_domains` before every use, so never decide anything by them:
 * see `server/utils/organizations/sso-store.ts`. No foreign key and no
 * cascade: the deletion of an organization deletes the row.
 */
export const ssoProviders = snakeCase.table(
  'sso_providers',
  {
    ...defaultSchema,
    providerId: text().notNull(),
    organizationId: integer({ mode: 'number' }).notNull(),
    issuer: text().notNull(),
    clientId: text().notNull(),
    oidcConfig: text().notNull(),
    domain: text().notNull(),
    domainVerified: integer({ mode: 'boolean' }).notNull(),
  },
  table => [
    uniqueIndex('uq_sso_providers_provider').on(table.providerId),
    uniqueIndex('uq_sso_providers_organization').on(table.organizationId),
  ],
)
