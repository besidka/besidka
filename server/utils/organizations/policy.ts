import type {
  ModelLimits,
  PricedModelInput,
} from '#shared/utils/allowed-models'
import type { RequestEvent } from 'nuxt/server'
import type {
  OrganizationFeatureGroupKey,
  OrganizationFeatureRules,
} from '#shared/utils/organization-features'
import type { OffTools } from '#shared/utils/tool-switches'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import type { H3EventContext } from 'h3'
import { eq } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  findOffToolOfModel,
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
import {
  readHiddenProviders,
  readHighestPrice,
} from '#shared/utils/organization-models'
import { ORGANIZATION_SUSPENDED_CODE } from '#shared/utils/organizations'
import {
  NO_OFF_TOOLS,
  TOOL_SWITCH_KEYS,
  readOffTools,
} from '#shared/utils/tool-switches'
import * as schema from '~~/server/db/schema'
import { getScopeSpaceId } from '~~/server/utils/keys/resolver'

/**
 * What an organization allows its members (BES-763), on top of what the host
 * and the site admin allow. It counts for work in the space of the
 * organization and never for the personal space. See "Features and models"
 * in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

export interface OrganizationPolicy extends ModelLimits {
  organizationName: string
  /** What the owners and admins chose. */
  featureRules: OrganizationFeatureRules
  /** What the site admin does not let this organization use (BES-764). */
  blockedFeatures: ReadonlySet<OrganizationFeatureGroupKey>
  /**
   * False while members may use their own keys. Then nobody but the member
   * decides about a feature that spends money.
   */
  isPaidByOrganization: boolean
  isSuspended: boolean
}

const { organizations } = schema

const CLOSED_POLICY: OrganizationPolicy = {
  organizationName: 'This organization',
  featureRules: Object.fromEntries(
    ORGANIZATION_FEATURE_GROUP_KEYS.map(groupKey => [groupKey, 'off']),
  ),
  blockedFeatures: new Set(),
  allowedModels: new Set(),
  hiddenProviders: new Set(),
  highestPrice: null,
  offTools: new Set(TOOL_SWITCH_KEYS),
  isPaidByOrganization: false,
  isSuspended: false,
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

export function toBlockedFeatures(
  siteFeatureRules: unknown,
): Set<OrganizationFeatureGroupKey> {
  const rules = readOrganizationFeatureRules(siteFeatureRules)

  return new Set(ORGANIZATION_FEATURE_GROUP_KEYS.filter((groupKey) => {
    return rules[groupKey] === 'off'
  }))
}

/** A suspended organization allows nothing. */
export function toOrganizationPolicy(row: {
  name: string
  featureRules: unknown
  allowedModels: unknown
  providerRules: unknown
  highestModelPrice: unknown
  allowsMemberKeys: boolean | null
  siteFeatureRules: unknown
  suspendedAt: Date | null
}): OrganizationPolicy {
  if (row.suspendedAt) {
    return { ...CLOSED_POLICY, organizationName: row.name, isSuspended: true }
  }

  const allowedModels = toAllowedModels(row.allowedModels)
  const featureRules = readOrganizationFeatureRules(row.featureRules)
  const blockedFeatures = toBlockedFeatures(row.siteFeatureRules)

  return {
    organizationName: row.name,
    featureRules,
    blockedFeatures,
    offTools: readOffTools((key) => {
      return featureRules[key] === 'off' || blockedFeatures.has(key)
    }),
    allowedModels,
    hiddenProviders: readHiddenProviders(row.providerRules),
    highestPrice: allowedModels
      ? null
      : readHighestPrice(row.highestModelPrice),
    isPaidByOrganization: row.allowsMemberKeys !== true,
    isSuspended: false,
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
      providerRules: organizations.providerRules,
      highestModelPrice: organizations.highestModelPrice,
      allowsMemberKeys: organizations.allowsMemberKeys,
      siteFeatureRules: organizations.siteFeatureRules,
      suspendedAt: organizations.suspendedAt,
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

/** The tools of a chat that are off. The personal space has none. */
export function getOffTools(policy: OrganizationPolicy | null): OffTools {
  return policy?.offTools ?? NO_OFF_TOOLS
}

/** For work that knows its keys, and so its space, but not the request. */
export async function loadKeyScopePolicy(
  db: Pick<DbClient, 'select'>,
  scope: KeyScope,
): Promise<OrganizationPolicy | null> {
  return await loadOrganizationPolicy(db, getScopeSpaceId(scope))
}

/** The same from the keys alone. The personal space reads nothing. */
export async function loadScopeOffTools(scope: KeyScope): Promise<OffTools> {
  return getScopeSpaceId(scope) === null
    ? NO_OFF_TOOLS
    : getOffTools(await loadKeyScopePolicy(useDb(), scope))
}

/** Off by the choice of the organization, or blocked by the site admin. */
export function isFeatureGroupOff(
  policy: OrganizationPolicy | null,
  groupKey: OrganizationFeatureGroupKey,
): boolean {
  return policy?.featureRules[groupKey] === 'off'
    || policy?.blockedFeatures.has(groupKey) === true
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
    && !policy.blockedFeatures.has(groupKey)
    && policy.featureRules[groupKey] === 'on'
    && isLabsFeatureOfGroup(groupKey, flag)
}

/**
 * A model of a gateway needs its `priceTier` here once the organization has a
 * highest price, and `supportsImageGeneration` once image generation is off.
 * `withGatewayPrice` reads both.
 */
export function isModelAllowed(
  policy: OrganizationPolicy | null,
  model: PricedModelInput,
): boolean {
  return isAllowedModel(policy, model)
}

export function createOrganizationSuspendedError(organizationName: string) {
  return createError({
    message: `${organizationName} is suspended`,
    status: 403,
    code: ORGANIZATION_SUSPENDED_CODE,
    why: 'The site admin suspended this organization. Its chats, files and '
      + 'keys are kept, but nobody can use them now.',
    fix: 'Switch to your personal space, or ask the site admin.',
  })
}

export function createFeatureGroupOffError(
  policy: OrganizationPolicy,
  groupKey: OrganizationFeatureGroupKey,
) {
  const { noun } = ORGANIZATION_FEATURE_GROUPS[groupKey]

  if (policy.isSuspended) {
    return createOrganizationSuspendedError(policy.organizationName)
  }

  if (policy.blockedFeatures.has(groupKey)) {
    return createError({
      message: `${policy.organizationName} cannot use ${noun}`,
      status: 403,
      code: ORGANIZATION_FEATURE_OFF_CODE,
      why: 'The site admin turned it off for this organization.',
      fix: 'Switch to your personal space, or ask the site admin.',
    })
  }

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
  model: PricedModelInput,
): void {
  if (!policy || isModelAllowed(policy, model)) {
    return
  }

  if (policy.isSuspended) {
    throw createOrganizationSuspendedError(policy.organizationName)
  }

  const offTool = findOffToolOfModel(policy, model)

  if (offTool) {
    throw createFeatureGroupOffError(policy, offTool)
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
