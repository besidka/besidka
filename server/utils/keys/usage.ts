import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import type { KeyScope, UsableKeyProviderId } from '~~/server/utils/keys/resolver'
import { and, eq, lt, notExists, sql } from 'drizzle-orm'
import { log } from 'evlog'
import {
  DELETED_ACCOUNT_USER_ID,
  addUsageMonths,
  getUsageMonthRange,
  KEY_USAGE_MONTHS,
  toUsageDay,
  toUsageMonth,
} from '#shared/utils/key-usage'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { readKeyOwnerType } from '~~/server/utils/keys/owner-copy'
import {
  buildErrorTelemetry,
  buildUsageTelemetry,
  classifyRequestError,
} from '~~/server/utils/organizations/telemetry/record'

/**
 * Adds up what requests on the key of somebody else have cost (BES-765). See
 * "Usage and limits" in `docs/organizations.md`. Requests on a person's own
 * key are not counted here, also not the ones in an organization. The same
 * numbers go to the monitoring service of the organization, if it has one
 * (BES-849).
 */

type DbClient = ReturnType<typeof useDb>

export interface KeyUsage {
  /** The scope that gave the key. Its feature is what the request was for. */
  scope: KeyScope
  provider: UsableKeyProviderId
  model: string
  /** In USD. Null when Besidka does not know the price. */
  cost: number | null
  /** When it differs from the one of the scope. */
  feature?: KeyUsageFeature
  requests?: number
  inputTokens?: number
  outputTokens?: number
  /** The provider did not report everything that it bills. */
  isEstimated?: boolean
  /** Saves a read when the caller knows it. */
  ownerType?: KeyOwnerType
}

const { keyUsageDaily, organizations, siteUsageReservations } = schema

/** The numbers that two rows of the same day and model add up. */
const SUMMED_COLUMNS = {
  requests: sql`${keyUsageDaily.requests} + excluded.requests`,
  inputTokens: sql`${keyUsageDaily.inputTokens} + excluded.input_tokens`,
  outputTokens: sql`${keyUsageDaily.outputTokens} + excluded.output_tokens`,
  cost: sql`${keyUsageDaily.cost} + excluded.cost`,
  estimatedRequests: sql`
    ${keyUsageDaily.estimatedRequests} + excluded.estimated_requests
  `,
  unpricedRequests: sql`
    ${keyUsageDaily.unpricedRequests} + excluded.unpriced_requests
  `,
}

const DAY_KEY = [
  keyUsageDaily.payerType,
  keyUsageDaily.payerId,
  keyUsageDaily.userId,
  keyUsageDaily.day,
  keyUsageDaily.feature,
  keyUsageDaily.provider,
  keyUsageDaily.model,
]

type KeyUsageRows = Parameters<
  ReturnType<DbClient['insert']>['select']
>[0]

/** Adds rows of a `select` to the days that they belong to. */
export function buildKeyUsageUpsert(
  db: DbClient,
  rows: KeyUsageRows,
  updatedAt?: Date,
) {
  return db
    .insert(keyUsageDaily)
    .select(rows as Parameters<
      ReturnType<typeof db.insert<typeof keyUsageDaily>>['select']
    >[0])
    .onConflictDoUpdate({
      target: DAY_KEY,
      set: { ...SUMMED_COLUMNS, ...(updatedAt ? { updatedAt } : {}) },
    })
}

function toCount(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0
}

async function addKeyUsage(db: DbClient, usage: KeyUsage): Promise<void> {
  const { scope } = usage

  if (scope.space.type !== 'organization') {
    return
  }

  const ownerType = usage.ownerType
    ?? await readKeyOwnerType(scope, usage.provider)

  if (ownerType !== 'organization') {
    return
  }

  const requests = usage.requests ?? 1
  const hasPrice = usage.cost !== null && Number.isFinite(usage.cost)
  const cost = hasPrice ? Math.max(0, usage.cost!) : 0
  const request = {
    feature: usage.feature ?? scope.feature ?? 'other',
    provider: usage.provider,
    model: usage.model,
    requests,
    inputTokens: toCount(usage.inputTokens),
    outputTokens: toCount(usage.outputTokens),
  }

  await db.batch([
    db
      .insert(keyUsageDaily)
      .values({
        ...request,
        payerType: 'organization',
        payerId: scope.space.organizationId,
        userId: scope.userId,
        day: toUsageDay(new Date()),
        cost,
        estimatedRequests: usage.isEstimated ? requests : 0,
        unpricedRequests: hasPrice ? 0 : requests,
      })
      .onConflictDoUpdate({
        target: DAY_KEY,
        set: { ...SUMMED_COLUMNS, updatedAt: new Date() },
      }),
    buildUsageTelemetry(
      db,
      { organizationId: scope.space.organizationId, userId: scope.userId },
      {
        ...request,
        cost: hasPrice ? cost : null,
        isEstimated: usage.isEstimated === true,
      },
    ),
  ])
}

/**
 * Call it after a request that a provider bills. It never throws: the person
 * keeps the answer when the count fails.
 */
export async function recordKeyUsage(
  usage: KeyUsage,
  db?: DbClient,
): Promise<void> {
  if (usage.scope.space.type === 'personal') {
    return
  }

  try {
    await addKeyUsage(db ?? useDb(), usage)
  } catch (exception) {
    log.error({
      action: 'key-usage-not-recorded',
      attributes: {
        keyUsage: {
          provider: usage.provider,
          feature: usage.feature ?? usage.scope.feature,
          ...exceptionSummary(exception),
        },
      },
    })
  }
}

/**
 * Call it when a request on a key fails at the provider. It costs nothing, so
 * only the telemetry of the organization gets it (BES-849): the kind of the
 * error and its status, never its text. It never throws.
 */
export async function recordKeyError(
  usage: Pick<
    KeyUsage,
    'scope' | 'provider' | 'model' | 'feature' | 'ownerType'
  >,
  exception: unknown,
  db?: DbClient,
): Promise<void> {
  const { scope } = usage
  const failure = classifyRequestError(exception)

  if (scope.space.type !== 'organization' || !failure) {
    return
  }

  try {
    const ownerType = usage.ownerType
      ?? await readKeyOwnerType(scope, usage.provider)

    if (ownerType !== 'organization') {
      return
    }

    await buildErrorTelemetry(
      db ?? useDb(),
      { organizationId: scope.space.organizationId, userId: scope.userId },
      {
        ...failure,
        feature: usage.feature ?? scope.feature ?? 'other',
        provider: usage.provider,
        model: usage.model,
      },
    )
  } catch (recordException) {
    log.error({
      action: 'organization-telemetry-not-recorded',
      attributes: {
        organizationTelemetry: {
          kind: 'error',
          ...exceptionSummary(recordException),
        },
      },
    })
  }
}

/** For the batch that deletes an organization. */
export function deleteUsageOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return db.delete(keyUsageDaily).where(and(
    eq(keyUsageDaily.payerType, 'organization'),
    eq(keyUsageDaily.payerId, organizationId),
  ))
}

/** Numbers that are too old, and the ones of organizations that are gone. */
export async function deleteOldKeyUsage(
  db: DbClient,
  now: Date = new Date(),
): Promise<void> {
  const oldestMonth = addUsageMonths(toUsageMonth(now), 1 - KEY_USAGE_MONTHS)

  await db.batch([
    db.delete(keyUsageDaily)
      .where(lt(keyUsageDaily.day, getUsageMonthRange(oldestMonth).from)),
    db.delete(keyUsageDaily).where(and(
      eq(keyUsageDaily.payerType, 'organization'),
      notExists(db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, keyUsageDaily.payerId))),
    )),
  ])
}

/** The payer keeps its totals without the person. */
export async function anonymizeKeyUsage(
  db: DbClient,
  userId: number,
): Promise<void> {
  if (userId === DELETED_ACCOUNT_USER_ID) {
    return
  }

  await db.batch([
    buildKeyUsageUpsert(
      db,
      db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: keyUsageDaily.createdAt,
          updatedAt: keyUsageDaily.updatedAt,
          payerType: keyUsageDaily.payerType,
          payerId: keyUsageDaily.payerId,
          userId: sql<number>`${DELETED_ACCOUNT_USER_ID}`.as('user_id'),
          day: keyUsageDaily.day,
          feature: keyUsageDaily.feature,
          provider: keyUsageDaily.provider,
          model: keyUsageDaily.model,
          requests: keyUsageDaily.requests,
          inputTokens: keyUsageDaily.inputTokens,
          outputTokens: keyUsageDaily.outputTokens,
          cost: keyUsageDaily.cost,
          estimatedRequests: keyUsageDaily.estimatedRequests,
          unpricedRequests: keyUsageDaily.unpricedRequests,
        })
        .from(keyUsageDaily)
        .where(eq(keyUsageDaily.userId, userId)),
    ),
    db.delete(keyUsageDaily).where(eq(keyUsageDaily.userId, userId)),
    db
      .update(siteUsageReservations)
      .set({ userId: DELETED_ACCOUNT_USER_ID })
      .where(eq(siteUsageReservations.userId, userId)),
  ])
}
