import type { AllowedModelInput } from '#shared/utils/allowed-models'
import type { RequestEvent } from 'nuxt/server'
import type {
  OrganizationFeatureGroupKey,
  OrganizationFeatureRules,
} from '#shared/utils/organization-features'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import type { H3EventContext } from 'h3'
import { eq } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  isAllowedModel,
  normalizeAllowedModelKey,
} from '#shared/utils/allowed-models'
import { getModel } from '#shared/utils/model'
import {
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_FEATURE_OFF_CODE,
  ORGANIZATION_MODEL_OFF_CODE,
  getOrganizationFeatureGroupKey,
  isLabsFeatureOfGroup,
  readOrganizationFeatureRules,
} from '#shared/utils/organization-features'
import * as schema from '~~/server/db/schema'
import { getScopeSpaceId } from '~~/server/utils/keys/resolver'

/**
 * What an organization allows its members (BES-763), on top of what the host
 * and the site admin allow. It counts for work in the space of the
 * organization and never for the personal space. See "Features and models"
 * in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

export interface OrganizationPolicy {
  organizationName: string
  featureRules: OrganizationFeatureRules
  /** Keys from `toAllowedModelKey`. Null means every model. */
  allowedModels: ReadonlySet<string> | null
  /**
   * False while members may use their own keys. Then nobody but the member
   * decides about a feature that spends money.
   */
  isPaidByOrganization: boolean
}

const { organizations } = schema

const CLOSED_POLICY: OrganizationPolicy = {
  organizationName: 'This organization',
  featureRules: Object.fromEntries(
    ORGANIZATION_FEATURE_GROUP_KEYS.map(groupKey => [groupKey, 'off']),
  ),
  allowedModels: new Set(),
  isPaidByOrganization: false,
}

function toAllowedModels(value: unknown): ReadonlySet<string> | null {
  if (value === null || value === undefined) {
    return null
  }

  return new Set(Array.isArray(value)
    ? value
      .filter(item => typeof item === 'string')
      .map(normalizeAllowedModelKey)
    : [])
}

export function toOrganizationPolicy(row: {
  name: string
  featureRules: unknown
  allowedModels: unknown
  allowsMemberKeys: boolean | null
}): OrganizationPolicy {
  return {
    organizationName: row.name,
    featureRules: readOrganizationFeatureRules(row.featureRules),
    allowedModels: toAllowedModels(row.allowedModels),
    isPaidByOrganization: row.allowsMemberKeys !== true,
  }
}

/**
 * Null for the personal space. An organization that is gone allows nothing.
 * It is read from D1 every time, so a change counts for the next request.
 */
export async function loadOrganizationPolicy(
  db: Pick<DbClient, 'select'>,
  spaceId: SpaceId,
): Promise<OrganizationPolicy | null> {
  if (spaceId === null) {
    return null
  }

  const [row] = await db
    .select({
      name: organizations.name,
      featureRules: organizations.featureRules,
      allowedModels: organizations.allowedModels,
      allowsMemberKeys: organizations.allowsMemberKeys,
    })
    .from(organizations)
    .where(eq(organizations.id, spaceId))
    .limit(1)

  return row ? toOrganizationPolicy(row) : CLOSED_POLICY
}

/** `loadOrganizationPolicy` once for each space of a request. */
export async function useOrganizationPolicy(
  event: Pick<RequestEvent, 'context'>,
  spaceId: SpaceId,
): Promise<OrganizationPolicy | null> {
  if (spaceId === null) {
    return null
  }

  const context = event.context as H3EventContext

  context.organizationPolicies ??= new Map()

  const loaded = context.organizationPolicies.get(spaceId)

  if (loaded) {
    return await loaded
  }

  const policy = loadOrganizationPolicy(useDb(), spaceId)

  context.organizationPolicies.set(spaceId, policy)

  return await policy
}

/** For work that knows its keys, and so its space, but not the request. */
export async function loadKeyScopePolicy(
  db: Pick<DbClient, 'select'>,
  scope: KeyScope,
): Promise<OrganizationPolicy | null> {
  return await loadOrganizationPolicy(db, getScopeSpaceId(scope))
}

export function isFeatureGroupOff(
  policy: OrganizationPolicy | null,
  groupKey: OrganizationFeatureGroupKey,
): boolean {
  return policy?.featureRules[groupKey] === 'off'
}

export function isFeatureOffByOrganization(
  policy: OrganizationPolicy | null,
  flag: string,
): boolean {
  const groupKey = getOrganizationFeatureGroupKey(flag)

  return groupKey !== null && isFeatureGroupOff(policy, groupKey)
}

/** The organization turned on what a member else turns on in Labs. */
export function isFeatureOnForEveryone(
  policy: OrganizationPolicy | null,
  flag: string,
): boolean {
  const groupKey = getOrganizationFeatureGroupKey(flag)

  return groupKey !== null
    && policy?.isPaidByOrganization === true
    && policy.featureRules[groupKey] === 'on'
    && isLabsFeatureOfGroup(groupKey, flag)
}

export function isModelAllowed(
  policy: OrganizationPolicy | null,
  model: AllowedModelInput,
): boolean {
  return isAllowedModel(policy?.allowedModels ?? null, model)
}

export function createFeatureGroupOffError(
  policy: OrganizationPolicy,
  groupKey: OrganizationFeatureGroupKey,
) {
  const { noun } = ORGANIZATION_FEATURE_GROUPS[groupKey]

  return createError({
    message: `${policy.organizationName} turned off ${noun}`,
    status: 403,
    code: ORGANIZATION_FEATURE_OFF_CODE,
    why: 'An owner or admin of the organization decides what members can '
      + 'use here.',
    fix: 'Ask them to turn it on, or switch to your personal space.',
  })
}

export function assertFeatureGroupAllowed(
  policy: OrganizationPolicy | null,
  groupKey: OrganizationFeatureGroupKey,
): void {
  if (policy && isFeatureGroupOff(policy, groupKey)) {
    throw createFeatureGroupOffError(policy, groupKey)
  }
}

/**
 * Refuses a model that the organization did not choose. Every route that
 * takes a model from the client asks this before it uses a key.
 */
export function assertModelAllowed(
  policy: OrganizationPolicy | null,
  model: AllowedModelInput,
): void {
  if (!policy || isModelAllowed(policy, model)) {
    return
  }

  const name = model.gatewayId
    ? model.modelId
    : getModel(model.modelId).model?.name ?? model.modelId

  throw createError({
    message: `${policy.organizationName} does not allow ${name}`,
    status: 403,
    code: ORGANIZATION_MODEL_OFF_CODE,
    why: 'An owner or admin of the organization chose the models that '
      + 'members can use here.',
    fix: 'Choose another model, or switch to your personal space.',
  })
}
