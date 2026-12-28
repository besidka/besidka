import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type {
  FeatureAdminAction,
  FeatureAdminContext,
} from '~~/server/utils/features/admin'
import type { SQL } from 'drizzle-orm'
import { and, eq, sql } from 'drizzle-orm'
import { ORGANIZATION_STORAGE_GIGABYTE } from '#shared/utils/organization-storage'
import * as schema from '~~/server/db/schema'
import {
  buildAuditValues,
  logFeatureAccess,
  throwAdminError,
} from '~~/server/utils/features/admin'
import { endOrganizationWork } from '~~/server/utils/organizations/end-work'
import { selectFeatureRules } from '~~/server/utils/organizations/feature-rules'

/**
 * What the site admin changes in an organization (BES-764). Every request of
 * a member reads these columns from D1, so a change counts for the next one.
 * The audit row goes into the same batch, so there is no change without a
 * record, and a change to the same state leaves none.
 */

type DbClient = ReturnType<typeof useDb>

const { featureAuditLog, organizations } = schema

interface OrganizationChange {
  action: FeatureAdminAction
  organizationId: number
  /** The changed value before the change, read inside the batch. */
  before: SQL
  after: Record<string, unknown>
  /** True when the change changes something. */
  condition: SQL
  values: Partial<Record<
    'seats' | 'siteFeatureRules' | 'storageLimitBytes' | 'suspendedAt',
    SQL
  >>
}

async function changeOrganization(
  context: FeatureAdminContext,
  db: DbClient,
  change: OrganizationChange,
): Promise<{ isChanged: boolean }> {
  const audit = buildAuditValues(context, {
    action: change.action,
    flag: null,
    targetUserId: null,
    targetOrganizationId: change.organizationId,
    before: null,
    after: change.after,
  })
  const isTarget = and(
    eq(organizations.id, change.organizationId),
    change.condition,
  )
  const [existing, recorded] = await db.batch([
    db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, change.organizationId)),
    db.insert(featureAuditLog).select(db
      .select({
        id: sql<number>`null`.as('id'),
        actorUserId: sql<number | null>`${audit.actorUserId}`
          .as('actor_user_id'),
        actorKind: sql<string>`${audit.actorKind}`.as('actor_kind'),
        clientId: sql<string | null>`${audit.clientId}`.as('client_id'),
        action: sql<string>`${audit.action}`.as('action'),
        flag: sql<string | null>`null`.as('flag'),
        targetUserId: sql<number | null>`null`.as('target_user_id'),
        targetOrganizationId: organizations.id,
        before: change.before.as('before'),
        after: sql<string>`${JSON.stringify(change.after)}`.as('after'),
        createdAt: sql<number>`${
          Math.floor(audit.createdAt.getTime() / 1000)
        }`.as('created_at'),
      })
      .from(organizations)
      .where(isTarget)).returning({ id: featureAuditLog.id }),
    db.update(organizations).set(change.values).where(isTarget),
  ])

  if (existing.length === 0) {
    throwAdminError(404, 'Organization not found', 'organization_not_found')
  }

  if (recorded.length === 0) {
    return { isChanged: false }
  }

  logFeatureAccess(context, {
    action: change.action,
    flag: null,
    targetUserId: null,
    effect: null,
    expiresAt: null,
    targetOrganizationId: change.organizationId,
    organization: change.after,
  })

  return { isChanged: true }
}

/**
 * Null goes back to the default number. Nobody is removed when there are more
 * members than seats: nobody new can be invited until the number fits again.
 */
export async function setOrganizationSeats(
  context: FeatureAdminContext,
  db: DbClient,
  organizationId: number,
  seats: number | null,
) {
  return await changeOrganization(context, db, {
    action: 'organization-seats.set',
    organizationId,
    before: sql`json_object('seats', ${organizations.seats})`,
    after: { seats },
    condition: sql`${organizations.seats} is not ${seats}`,
    values: { seats: sql`${seats}` },
  })
}

/**
 * Null goes back to the default storage. Nothing is deleted when the shared
 * projects hold more than that: no file can be added until they fit again.
 */
export async function setOrganizationStorage(
  context: FeatureAdminContext,
  db: DbClient,
  organizationId: number,
  gigabytes: number | null,
) {
  const bytes = gigabytes === null
    ? null
    : gigabytes * ORGANIZATION_STORAGE_GIGABYTE

  return await changeOrganization(context, db, {
    action: 'organization-storage.set',
    organizationId,
    before: sql`json_object('bytes', ${organizations.storageLimitBytes})`,
    after: { bytes },
    condition: sql`${organizations.storageLimitBytes} is not ${bytes}`,
    values: { storageLimitBytes: sql`${bytes}` },
  })
}

/**
 * Blocks one group of features for an organization or lets it use the group
 * again. The choice of its owners and admins stays saved and counts again
 * after that.
 */
export async function setOrganizationFeatureAllowed(
  context: FeatureAdminContext,
  db: DbClient,
  organizationId: number,
  input: { feature: OrganizationFeatureGroupKey, isAllowed: boolean },
) {
  const path = `$."${input.feature}"`
  const rules = selectFeatureRules(organizations.siteFeatureRules)
  const isBlocked = sql`(json_extract(${rules}, ${path}) is 'off')`

  return await changeOrganization(context, db, {
    action: 'organization-feature.set',
    organizationId,
    before: sql`json_object(
      'feature', ${input.feature},
      'isAllowed', json(iif(${isBlocked}, 'false', 'true'))
    )`,
    after: { ...input },
    condition: input.isAllowed ? isBlocked : sql`not ${isBlocked}`,
    values: {
      siteFeatureRules: input.isAllowed
        ? sql`json_remove(${rules}, ${path})`
        : sql`json_set(${rules}, ${path}, 'off')`,
    },
  })
}

/**
 * Closes the space of an organization for everybody, and ends the voice calls
 * and research that run there. Nothing is deleted and nobody is removed, so
 * `restoreOrganization` brings everything back.
 */
export async function suspendOrganization(
  context: FeatureAdminContext,
  db: DbClient,
  organizationId: number,
) {
  const now = Math.floor((context.now ?? new Date()).getTime() / 1000)
  const result = await changeOrganization(context, db, {
    action: 'organization.suspend',
    organizationId,
    before: sql`json_object('isSuspended', json('false'))`,
    after: { isSuspended: true },
    condition: sql`${organizations.suspendedAt} is null`,
    values: { suspendedAt: sql`${now}` },
  })

  await endOrganizationWork(db, { organizationId }, context.logger)

  return result
}

export async function restoreOrganization(
  context: FeatureAdminContext,
  db: DbClient,
  organizationId: number,
) {
  return await changeOrganization(context, db, {
    action: 'organization.restore',
    organizationId,
    before: sql`json_object('isSuspended', json('true'))`,
    after: { isSuspended: false },
    condition: sql`${organizations.suspendedAt} is not null`,
    values: { suspendedAt: sql`null` },
  })
}
