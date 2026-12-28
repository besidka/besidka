import { index, integer, real, snakeCase, text } from 'drizzle-orm/sqlite-core'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import {
  ORGANIZATION_APPEARANCE_ACTIONS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_LIMIT_ACTIONS,
  ORGANIZATION_POLICY_ACTIONS,
  ORGANIZATION_TELEMETRY_ACTIONS,
} from '#shared/utils/organization-features'
import {
  defaultSchemaCreatedAtOnly,
  defaultSchemaIdOnly,
} from '../../utils/schema'

/**
 * The record of every change of the features and models that an organization
 * allows (BES-763). `actorUserId` becomes null when that person deletes their
 * account. No foreign key and no cascade, like the record of the keys. The
 * changes of the monthly limits are here too (BES-765): `amount` in USD, and
 * `memberUserId` for the limit of one member, also null after they are gone.
 * So are the changes of the appearance (BES-839), with the theme that was set,
 * and the ones of the telemetry (BES-849), without its address. `detail` is
 * the provider that was hidden or shown, or the highest price of a model
 * (BES-848).
 */
export const organizationPolicyEvents = snakeCase.table(
  'organization_policy_events',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    actorUserId: integer({ mode: 'number' }),
    action: text({
      enum: [
        ...ORGANIZATION_POLICY_ACTIONS,
        ...ORGANIZATION_LIMIT_ACTIONS,
        ...ORGANIZATION_APPEARANCE_ACTIONS,
        ...ORGANIZATION_TELEMETRY_ACTIONS,
      ],
    }).notNull(),
    feature: text({ enum: ORGANIZATION_FEATURE_GROUP_KEYS }),
    models: integer({ mode: 'number' }),
    memberUserId: integer({ mode: 'number' }),
    amount: real(),
    detail: text(),
    colorTheme: text({ mode: 'json' }).$type<ColorThemeChoice>(),
  },
  table => [
    index('idx_organization_policy_events_organization')
      .on(table.organizationId, table.id),
    index('idx_organization_policy_events_actor').on(table.actorUserId),
    index('idx_organization_policy_events_member').on(table.memberUserId),
  ],
)
