import type {
  TelemetryAdminData,
  TelemetryErrorData,
  TelemetryUsageData,
} from '#shared/utils/organization-telemetry'
import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  TELEMETRY_DELIVERY_ERRORS,
  TELEMETRY_EVENT_KINDS,
} from '#shared/utils/organization-telemetry'
import { defaultSchema, defaultSchemaIdOnly } from '../../utils/schema'

/**
 * Where an organization wants its telemetry (BES-849), at most one row for
 * each. Only `server/utils/organizations/telemetry/send.ts` reads the headers,
 * which hold the key. `lastError` is empty after a delivery that worked.
 * Nothing is sent before `nextAttemptAt`, and `leaseUntil` keeps a second run
 * of the sender away. No foreign key and no cascade, like the other tables of
 * an organization.
 */
export const organizationTelemetry = snakeCase.table(
  'organization_telemetry',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    endpoint: text().notNull(),
    headersEncrypted: text().notNull(),
    failures: integer({ mode: 'number' }).notNull(),
    lastDeliveredAt: integer({ mode: 'timestamp' }),
    lastError: text({ enum: TELEMETRY_DELIVERY_ERRORS }),
    lastErrorAt: integer({ mode: 'timestamp' }),
    nextAttemptAt: integer({ mode: 'timestamp' }).notNull(),
    leaseUntil: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_telemetry_organization')
      .on(table.organizationId),
  ],
)

/**
 * What waits for the next delivery. A row is deleted once the service has it,
 * and after a day in any case. `data` holds only the fields of the types in
 * `shared/utils/organization-telemetry.ts`. `eventId` goes out with the event,
 * so a service can drop one that came twice; the serial `id` stays here,
 * because it would tell how much other organizations do. `userId` and
 * `memberUserId` become null when that person deletes their account.
 */
export const organizationTelemetryEvents = snakeCase.table(
  'organization_telemetry_events',
  {
    ...defaultSchemaIdOnly,
    createdAt: integer({ mode: 'timestamp_ms' }).notNull(),
    eventId: text().notNull(),
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }),
    memberUserId: integer({ mode: 'number' }),
    kind: text({ enum: TELEMETRY_EVENT_KINDS }).notNull(),
    data: text({ mode: 'json' })
      .$type<TelemetryUsageData | TelemetryErrorData | TelemetryAdminData>()
      .notNull(),
  },
  table => [
    index('idx_organization_telemetry_events_organization')
      .on(table.organizationId, table.id),
    index('idx_organization_telemetry_events_created').on(table.createdAt),
    index('idx_organization_telemetry_events_user').on(table.userId),
    index('idx_organization_telemetry_events_member').on(table.memberUserId),
  ],
)
