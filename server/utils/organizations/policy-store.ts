import type {
  OrganizationPolicyEventItem,
  OrganizationPolicyPayload,
} from '#shared/types/organization-policy.d'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type {
  OrganizationAppearanceAction,
  OrganizationFeatureGroupKey,
  OrganizationFeatureState,
  OrganizationLimitAction,
  OrganizationPolicyAction,
  OrganizationTelemetryAction,
} from '#shared/utils/organization-features'
import type { OrganizationHighestPrice } from '#shared/utils/organization-models'
import type { SQL } from 'drizzle-orm'
import { and, desc, eq, inArray, notExists, sql } from 'drizzle-orm'
import {
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_POLICY_ACTIONS,
  ORGANIZATION_POLICY_EVENTS_LIMIT,
} from '#shared/utils/organization-features'
import { readHighestPrice } from '#shared/utils/organization-models'
import * as schema from '~~/server/db/schema'
import { selectFeatureRules } from '~~/server/utils/organizations/feature-rules'
import { loadOrganizationPolicy } from '~~/server/utils/organizations/policy'

/**
 * Saves and lists what an organization allows its members (BES-763).
 * `server/utils/organizations/policy.ts` reads it for every request. Every
 * change goes into one batch with its record, so there is no change without a
 * record.
 */

type DbClient = ReturnType<typeof useDb>

export interface OrganizationPolicyChange {
  organizationId: number
  actorUserId: number
}

const { organizationPolicyEvents, organizations } = schema

const ACTION_BY_STATE: Readonly<
  Record<OrganizationFeatureState, OrganizationPolicyAction>
> = {
  off: 'feature-off',
  allowed: 'feature-allowed',
  on: 'feature-on',
}

interface OrganizationEvent {
  action: OrganizationPolicyAction
    | OrganizationLimitAction
    | OrganizationAppearanceAction
    | OrganizationTelemetryAction
  feature?: OrganizationFeatureGroupKey
  /** How many models were chosen. */
  models?: number | null
  /** Whose limit it is, when it is of one member. */
  memberUserId?: number
  /** The limit in USD. */
  amount?: number | null
  /** The provider that was hidden or shown, or the highest price. */
  detail?: string | null
  colorTheme?: ColorThemeChoice
}

/**
 * Adds the record if `condition` holds at the moment of the change, and the
 * organization still exists. It goes before the change in the batch.
 */
export function recordOrganizationEvent(
  db: DbClient,
  change: OrganizationPolicyChange,
  event: OrganizationEvent,
  condition: SQL,
) {
  return db.insert(organizationPolicyEvents).select(db
    .select({
      id: sql<number>`null`.as('id'),
      createdAt: sql<Date>`unixepoch()`.as('created_at'),
      organizationId: organizations.id,
      actorUserId: sql<number>`${change.actorUserId}`.as('actor_user_id'),
      action: sql<OrganizationEvent['action']>`${event.action}`.as('action'),
      feature: sql<OrganizationFeatureGroupKey | null>`
        ${event.feature ?? null}
      `.as('feature'),
      models: sql<number | null>`${event.models ?? null}`.as('models'),
      memberUserId: sql<number | null>`${event.memberUserId ?? null}`
        .as('member_user_id'),
      amount: sql<number | null>`${event.amount ?? null}`.as('amount'),
      detail: sql<string | null>`${event.detail ?? null}`.as('detail'),
      colorTheme: sql<ColorThemeChoice | null>`
        ${event.colorTheme ? JSON.stringify(event.colorTheme) : null}
      `.as('color_theme'),
    })
    .from(organizations)
    .where(and(eq(organizations.id, change.organizationId), condition)))
}

export async function readOrganizationPolicy(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationPolicyPayload> {
  const policy = await loadOrganizationPolicy(db, organizationId)

  return {
    features: Object.fromEntries(
      ORGANIZATION_FEATURE_GROUP_KEYS.map((groupKey) => {
        return [groupKey, policy?.featureRules[groupKey] ?? 'allowed']
      }),
    ) as OrganizationPolicyPayload['features'],
    allowedModels: policy?.allowedModels ? [...policy.allowedModels] : null,
    hiddenProviders: [...policy?.hiddenProviders ?? []],
    highestPrice: readHighestPrice(policy?.highestPrice),
    isPaidByOrganization: policy?.isPaidByOrganization ?? false,
    blockedFeatures: [...policy?.blockedFeatures ?? []],
  }
}

type OrganizationStatement
  = | ReturnType<typeof recordOrganizationEvent>
    | ReturnType<typeof updateOrganizationPolicy>

function updateOrganizationPolicy(
  db: DbClient,
  { organizationId }: OrganizationPolicyChange,
  values: Partial<Record<
    'allowedModels' | 'featureRules' | 'highestModelPrice' | 'providerRules',
    SQL
  >>,
) {
  return db
    .update(organizations)
    .set(values)
    .where(eq(organizations.id, organizationId))
}

async function runBatch(
  db: DbClient,
  statements: OrganizationStatement[],
): Promise<void> {
  const [first, ...others] = statements

  if (first) {
    await db.batch([first, ...others])
  }
}

/** Changes these groups and leaves the others, also in two tabs at once. */
export async function setOrganizationFeatureStates(
  db: DbClient,
  change: OrganizationPolicyChange,
  features: readonly OrganizationFeatureGroupKey[],
  state: OrganizationFeatureState,
): Promise<void> {
  const savedRules = selectFeatureRules(organizations.featureRules)

  await runBatch(db, features.flatMap((feature) => {
    const path = `$."${feature}"`
    const savedState = sql`
      coalesce(json_extract(${savedRules}, ${path}), 'allowed')
    `

    return [
      recordOrganizationEvent(
        db,
        change,
        { action: ACTION_BY_STATE[state], feature },
        sql`${savedState} <> ${state}`,
      ),
      updateOrganizationPolicy(db, change, {
        featureRules: state === 'allowed'
          ? sql`json_remove(${savedRules}, ${path})`
          : sql`json_set(${savedRules}, ${path}, ${state})`,
      }),
    ]
  }))
}

/** Hides these providers and gateways from the members, or shows them. */
export async function setOrganizationProvidersShown(
  db: DbClient,
  change: OrganizationPolicyChange,
  keyProviderIds: readonly string[],
  isShown: boolean,
): Promise<void> {
  const savedRules = sql`coalesce(${organizations.providerRules}, '{}')`

  await runBatch(db, keyProviderIds.flatMap((keyProviderId) => {
    const path = `$."${keyProviderId}"`
    const isHidden = sql`(json_extract(${savedRules}, ${path}) is 'off')`

    return [
      recordOrganizationEvent(
        db,
        change,
        {
          action: isShown ? 'provider-on' : 'provider-off',
          detail: keyProviderId,
        },
        isShown ? isHidden : sql`not ${isHidden}`,
      ),
      updateOrganizationPolicy(db, change, {
        providerRules: isShown
          ? sql`json_remove(${savedRules}, ${path})`
          : sql`json_set(${savedRules}, ${path}, 'off')`,
      }),
    ]
  }))
}

/**
 * Null allows every model, up to `highestPrice`. The list is saved as a
 * whole. A list has no highest price: the admins already chose every model.
 */
export async function setOrganizationModels(
  db: DbClient,
  change: OrganizationPolicyChange,
  input: {
    allowedModels: string[] | null
    highestPrice: OrganizationHighestPrice | null
  },
): Promise<void> {
  const { allowedModels } = input
  const highestPrice = allowedModels ? null : input.highestPrice
  const nextModels = allowedModels
    ? JSON.stringify(allowedModels.toSorted())
    : null

  await runBatch(db, [
    recordOrganizationEvent(
      db,
      change,
      {
        action: allowedModels ? 'models-chosen' : 'models-all',
        models: allowedModels?.length ?? null,
      },
      sql`${organizations.allowedModels} is not ${nextModels}`,
    ),
    ...allowedModels
      ? []
      : [recordOrganizationEvent(
        db,
        change,
        {
          action: highestPrice ? 'price-limited' : 'price-any',
          detail: highestPrice,
        },
        sql`${organizations.highestModelPrice} is not ${highestPrice}`,
      )],
    updateOrganizationPolicy(db, change, {
      allowedModels: sql`${nextModels}`,
      highestModelPrice: sql`${highestPrice}`,
    }),
  ])
}

/** Without the changes of the limits, which the Usage page lists. */
export async function listOrganizationPolicyEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationPolicyEventItem[]> {
  const rows = await db
    .select({
      id: organizationPolicyEvents.id,
      action: organizationPolicyEvents.action,
      feature: organizationPolicyEvents.feature,
      models: organizationPolicyEvents.models,
      detail: organizationPolicyEvents.detail,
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
        ...ORGANIZATION_POLICY_ACTIONS,
      ]),
    ))
    .orderBy(desc(organizationPolicyEvents.id))
    .limit(ORGANIZATION_POLICY_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      action: row.action as OrganizationPolicyAction,
      id: String(row.id),
      createdAt: row.createdAt.toISOString(),
    }
  })
}

/** For the batch that deletes an organization. */
export function deletePolicyEventsOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return db.delete(organizationPolicyEvents)
    .where(eq(organizationPolicyEvents.organizationId, organizationId))
}

/** The record of organizations that are gone. */
export async function deleteOrphanedOrganizationPolicyEvents(
  db: DbClient,
): Promise<void> {
  await db.delete(organizationPolicyEvents)
    .where(notExists(db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, organizationPolicyEvents.organizationId))))
}

/** The organization keeps the record without the person. */
export async function anonymizeOrganizationPolicyEvents(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.batch([
    db
      .update(organizationPolicyEvents)
      .set({ actorUserId: null })
      .where(eq(organizationPolicyEvents.actorUserId, userId)),
    db
      .update(organizationPolicyEvents)
      .set({ memberUserId: null })
      .where(eq(organizationPolicyEvents.memberUserId, userId)),
  ])
}
