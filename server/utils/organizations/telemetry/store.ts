import type {
  OrganizationTelemetryEventItem,
  OrganizationTelemetryItem,
} from '#shared/types/organization-telemetry.d'
import type { OrganizationTelemetryAction } from '#shared/utils/organization-features'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, desc, eq, inArray, lt, notExists, sql } from 'drizzle-orm'
import {
  ORGANIZATION_POLICY_EVENTS_LIMIT,
  ORGANIZATION_TELEMETRY_ACTIONS,
} from '#shared/utils/organization-features'
import { TELEMETRY_EVENT_TTL_HOURS } from '#shared/utils/organization-telemetry'
import * as schema from '~~/server/db/schema'
import { recordOrganizationEvent } from '~~/server/utils/organizations/policy-store'

/**
 * The address of the monitoring service of an organization (BES-849). Nothing
 * here reads the key, so no route can return it.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizationPolicyEvents,
  organizationTelemetry,
  organizationTelemetryEvents,
  organizations,
} = schema

export async function readOrganizationTelemetry(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationTelemetryItem | null> {
  const [row] = await db
    .select({
      endpoint: organizationTelemetry.endpoint,
      lastDeliveredAt: organizationTelemetry.lastDeliveredAt,
      lastError: organizationTelemetry.lastError,
      lastErrorAt: organizationTelemetry.lastErrorAt,
      nextAttemptAt: organizationTelemetry.nextAttemptAt,
    })
    .from(organizationTelemetry)
    .where(eq(organizationTelemetry.organizationId, organizationId))
    .limit(1)

  return row
    ? {
      endpoint: row.endpoint,
      lastDeliveredAt: row.lastDeliveredAt?.toISOString() ?? null,
      lastError: row.lastError,
      lastErrorAt: row.lastError
        ? row.lastErrorAt?.toISOString() ?? null
        : null,
      nextAttemptAt: row.lastError ? row.nextAttemptAt.toISOString() : null,
    }
    : null
}

/** For the members: who gets the data. */
export async function readOrganizationTelemetryHost(
  db: DbClient,
  organizationId: number,
): Promise<string | null> {
  const telemetry = await readOrganizationTelemetry(db, organizationId)

  return telemetry ? new URL(telemetry.endpoint).host : null
}

function hasTelemetry(organizationId: number) {
  return sql`exists (
    select 1 from organization_telemetry t
    where t.organization_id = ${organizationId}
  )`
}

/**
 * Saves an address that a check has just reached. The key is always part of
 * it: with a saved one, somebody could enter another address to receive it.
 * What waited for the old address goes to the new one.
 */
export async function saveOrganizationTelemetry(
  db: DbClient,
  change: OrganizationPolicyChange,
  target: { endpoint: string, headersEncrypted: string },
): Promise<void> {
  const { organizationId } = change
  const now = Math.floor(Date.now() / 1000)
  const isSaved = hasTelemetry(organizationId)

  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      { action: 'telemetry-saved' },
      sql`not ${isSaved}`,
    ),
    recordOrganizationEvent(
      db,
      change,
      { action: 'telemetry-replaced' },
      isSaved,
    ),
    db.insert(organizationTelemetry)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`${now}`.as('created_at'),
          updatedAt: sql<Date>`${now}`.as('updated_at'),
          organizationId: sql<number>`${organizations.id}`
            .as('organization_id'),
          endpoint: sql<string>`${target.endpoint}`.as('endpoint'),
          headersEncrypted: sql<string>`${target.headersEncrypted}`
            .as('headers_encrypted'),
          failures: sql<number>`0`.as('failures'),
          lastDeliveredAt: sql<Date>`${now}`.as('last_delivered_at'),
          lastError: sql<null>`null`.as('last_error'),
          lastErrorAt: sql<null>`null`.as('last_error_at'),
          nextAttemptAt: sql<Date>`${now}`.as('next_attempt_at'),
          leaseUntil: sql<null>`null`.as('lease_until'),
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId)))
      .onConflictDoUpdate({
        target: organizationTelemetry.organizationId,
        set: {
          updatedAt: sql`excluded.updated_at`,
          endpoint: sql`excluded.endpoint`,
          headersEncrypted: sql`excluded.headers_encrypted`,
          failures: sql`excluded.failures`,
          lastDeliveredAt: sql`excluded.last_delivered_at`,
          lastError: null,
          lastErrorAt: null,
          nextAttemptAt: sql`excluded.next_attempt_at`,
          leaseUntil: null,
        },
      }),
  ])
}

/** For the batch that deletes an organization. */
export function deleteTelemetryOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return [
    db.delete(organizationTelemetry)
      .where(eq(organizationTelemetry.organizationId, organizationId)),
    db.delete(organizationTelemetryEvents)
      .where(eq(organizationTelemetryEvents.organizationId, organizationId)),
  ] as const
}

/** Ends it at once: what still waited is deleted and never sent. */
export async function deleteOrganizationTelemetry(
  db: DbClient,
  change: OrganizationPolicyChange,
): Promise<void> {
  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      { action: 'telemetry-deleted' },
      hasTelemetry(change.organizationId),
    ),
    ...deleteTelemetryOfOrganization(db, change.organizationId),
  ])
}

export async function listOrganizationTelemetryEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationTelemetryEventItem[]> {
  const rows = await db
    .select({
      id: organizationPolicyEvents.id,
      action: organizationPolicyEvents.action,
      createdAt: organizationPolicyEvents.createdAt,
      actorName: schema.users.name,
    })
    .from(organizationPolicyEvents)
    .leftJoin(
      schema.users,
      eq(schema.users.id, organizationPolicyEvents.actorUserId),
    )
    .where(and(
      eq(organizationPolicyEvents.organizationId, organizationId),
      inArray(organizationPolicyEvents.action, [
        ...ORGANIZATION_TELEMETRY_ACTIONS,
      ]),
    ))
    .orderBy(desc(organizationPolicyEvents.id))
    .limit(ORGANIZATION_POLICY_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      id: String(row.id),
      action: row.action as OrganizationTelemetryAction,
      createdAt: row.createdAt.toISOString(),
    }
  })
}

/** Events that nobody took for a day, and those of a gone organization. */
export async function deleteOldTelemetry(
  db: DbClient,
  now: Date = new Date(),
): Promise<void> {
  const oldest = new Date(
    now.getTime() - TELEMETRY_EVENT_TTL_HOURS * 60 * 60 * 1000,
  )

  await db.batch([
    db.delete(organizationTelemetryEvents)
      .where(lt(organizationTelemetryEvents.createdAt, oldest)),
    db.delete(organizationTelemetryEvents)
      .where(notExists(db
        .select({ id: organizationTelemetry.id })
        .from(organizationTelemetry)
        .where(eq(
          organizationTelemetry.organizationId,
          organizationTelemetryEvents.organizationId,
        )))),
    db.delete(organizationTelemetry)
      .where(notExists(db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationTelemetry.organizationId)))),
  ])
}

/** What waits stays in the queue, without the person. */
export async function anonymizeTelemetryEvents(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.batch([
    db
      .update(organizationTelemetryEvents)
      .set({ userId: null })
      .where(eq(organizationTelemetryEvents.userId, userId)),
    db
      .update(organizationTelemetryEvents)
      .set({ memberUserId: null })
      .where(eq(organizationTelemetryEvents.memberUserId, userId)),
  ])
}
