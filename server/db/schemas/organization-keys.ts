import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  ORGANIZATION_KEY_ACTIONS,
  ORGANIZATION_KEY_PROVIDERS,
} from '#shared/utils/organization-keys'
import {
  defaultSchema,
  defaultSchemaCreatedAtOnly,
  defaultSchemaIdOnly,
} from '../../utils/schema'

/**
 * The provider, search and gateway keys of an organization (BES-762). The
 * organization pays for them, so they outlive the account of the person who
 * saved them. Only `server/utils/keys/` reads the key values. No foreign key
 * and no cascade: see "Keys" in `docs/organizations.md` for what deletes the
 * rows.
 */
export const organizationKeys = snakeCase.table(
  'organization_keys',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    provider: text({ enum: ORGANIZATION_KEY_PROVIDERS }).notNull(),
    apiKey: text().notNull(),
    paidTierConfirmedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_keys_organization_provider')
      .on(table.organizationId, table.provider),
  ],
)

/**
 * The record of every change of the keys of an organization. It never holds
 * a key or a part of one. `actorUserId` becomes null when that person deletes
 * their account.
 */
export const organizationKeyEvents = snakeCase.table(
  'organization_key_events',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    actorUserId: integer({ mode: 'number' }),
    action: text({ enum: ORGANIZATION_KEY_ACTIONS }).notNull(),
    provider: text({ enum: ORGANIZATION_KEY_PROVIDERS }),
  },
  table => [
    index('idx_organization_key_events_organization')
      .on(table.organizationId, table.id),
    index('idx_organization_key_events_actor').on(table.actorUserId),
  ],
)
