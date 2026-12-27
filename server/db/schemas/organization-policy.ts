import { index, integer, snakeCase, text } from 'drizzle-orm/sqlite-core'
import {
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_POLICY_ACTIONS,
} from '#shared/utils/organization-features'
import {
  defaultSchemaCreatedAtOnly,
  defaultSchemaIdOnly,
} from '../../utils/schema'

/**
 * The record of every change of the features and models that an organization
 * allows (BES-763). `actorUserId` becomes null when that person deletes their
 * account. No foreign key and no cascade, like the record of the keys.
 */
export const organizationPolicyEvents = snakeCase.table(
  'organization_policy_events',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    actorUserId: integer({ mode: 'number' }),
    action: text({ enum: ORGANIZATION_POLICY_ACTIONS }).notNull(),
    feature: text({ enum: ORGANIZATION_FEATURE_GROUP_KEYS }),
    models: integer({ mode: 'number' }),
  },
  table => [
    index('idx_organization_policy_events_organization')
      .on(table.organizationId, table.id),
    index('idx_organization_policy_events_actor').on(table.actorUserId),
  ],
)
