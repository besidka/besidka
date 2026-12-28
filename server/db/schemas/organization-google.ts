import type { OrganizationGoogleToolRules } from '#shared/utils/organization-google'
import { integer, snakeCase, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { defaultSchema } from '../../utils/schema'

/**
 * The Google OAuth client of an organization with what its members can use
 * through it (BES-828), one row for an organization. Only
 * `server/utils/organizations/google-client.ts` reads the secret. `revision`
 * is new with every saved client, and a connection in `google_connections`
 * names the one it was made with, so every older connection ends. `toolRules`
 * has only the tools that somebody changed. `rejectedAt` is set when Google
 * stops accepting the client. No foreign key and no cascade, like the other
 * tables of an organization.
 */
export const organizationGoogleClients = snakeCase.table(
  'organization_google_clients',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    clientId: text().notNull(),
    clientSecretEncrypted: text().notNull(),
    revision: text().notNull(),
    isDriveOn: integer({ mode: 'boolean' }).notNull(),
    isGmailOn: integer({ mode: 'boolean' }).notNull(),
    isCalendarOn: integer({ mode: 'boolean' }).notNull(),
    toolRules: text({ mode: 'json' })
      .$type<OrganizationGoogleToolRules>()
      .notNull(),
    rejectedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_google_clients_organization')
      .on(table.organizationId),
  ],
)
