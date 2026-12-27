import type {
  AdminOrganizationCreation,
} from '#shared/types/admin-organizations.d'
import type {
  FeatureRulePatch,
  OrganizationCreationMode,
} from '#shared/utils/features/admin-schemas'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import type {
  FeatureEvaluationConfig,
  FeatureRule,
} from '~~/server/utils/features/provider'
import { and, asc, eq, gt, isNull, or } from 'drizzle-orm'
import {
  ADMIN_ORGANIZATION_CREATORS_LIMIT,
  FEATURE_BASIS_POINTS_TOTAL,
} from '#shared/utils/features/admin-schemas'
import {
  ORGANIZATIONS_CREATE_FLAG,
  ORGANIZATIONS_FLAG,
} from '#shared/utils/organizations'
import * as schema from '~~/server/db/schema'
import { setFeatureGrant, setFeatureRule } from '~~/server/utils/features/admin'
import {
  evaluateFeature,
  loadUserFeatureState,
  readFeatureRules,
} from '~~/server/utils/features/evaluate'

/**
 * Who may create an organization (BES-764). It is the rule and the grants of
 * the `organizations.create` feature, so the Features page shows the same
 * state. Everyone means everyone who has the `organizations` feature: this
 * setting never opens organizations to somebody who does not have them.
 */

type DbClient = ReturnType<typeof useDb>

const RULE_BY_MODE: Readonly<
  Record<OrganizationCreationMode, FeatureRulePatch>
> = {
  nobody: { enabled: false },
  chosen: { enabled: true, rolloutBps: 0, allowRoles: null },
  everyone: {
    enabled: true,
    rolloutBps: FEATURE_BASIS_POINTS_TOTAL,
    allowRoles: null,
  },
}

/** Without a rule the feature is on for site admins and chosen people. */
export function toOrganizationCreationMode(
  rule: Pick<FeatureRule, 'enabled' | 'rolloutBps' | 'allowRoles'> | undefined,
): AdminOrganizationCreation['mode'] {
  if (!rule) {
    return 'chosen'
  }

  if (!rule.enabled) {
    return 'nobody'
  }

  if (rule.rolloutBps >= FEATURE_BASIS_POINTS_TOTAL) {
    return 'everyone'
  }

  const isAdminOnly = rule.allowRoles === null
    || rule.allowRoles.join() === 'admin'

  return rule.rolloutBps === 0 && isAdminOnly ? 'chosen' : 'custom'
}

export async function readOrganizationCreation(
  db: DbClient,
  now: Date = new Date(),
): Promise<AdminOrganizationCreation> {
  const { featureGrants, users } = schema
  const [rules, people] = await Promise.all([
    readFeatureRules(db),
    db
      .select({
        grantId: featureGrants.id,
        userId: featureGrants.userId,
        name: users.name,
        email: users.email,
      })
      .from(featureGrants)
      .leftJoin(users, eq(users.id, featureGrants.userId))
      .where(and(
        eq(featureGrants.flag, ORGANIZATIONS_CREATE_FLAG),
        eq(featureGrants.effect, 'allow'),
        or(isNull(featureGrants.expiresAt), gt(featureGrants.expiresAt, now)),
      ))
      .orderBy(asc(featureGrants.id))
      .limit(ADMIN_ORGANIZATION_CREATORS_LIMIT),
  ])

  return {
    mode: toOrganizationCreationMode(rules[ORGANIZATIONS_CREATE_FLAG]),
    people,
  }
}

export async function setOrganizationCreationMode(
  context: FeatureAdminContext,
  mode: OrganizationCreationMode,
): Promise<void> {
  await setFeatureRule(context, ORGANIZATIONS_CREATE_FLAG, RULE_BY_MODE[mode])
}

/**
 * Lets a person create organizations. Somebody without the `organizations`
 * feature gets it too, because the permission to create one does nothing
 * without it.
 */
export async function addOrganizationCreator(
  context: FeatureAdminContext,
  db: DbClient,
  config: FeatureEvaluationConfig,
  userId: number,
): Promise<void> {
  const { featureGrants } = schema
  const [rules, userState, permanentGrants] = await Promise.all([
    readFeatureRules(db),
    loadUserFeatureState(db, userId),
    db
      .select({ id: featureGrants.id })
      .from(featureGrants)
      .where(and(
        eq(featureGrants.userId, userId),
        eq(featureGrants.flag, ORGANIZATIONS_CREATE_FLAG),
        eq(featureGrants.effect, 'allow'),
        isNull(featureGrants.expiresAt),
      ))
      .limit(1),
  ])
  const feature = await evaluateFeature(
    ORGANIZATIONS_FLAG,
    { rules, userState, config },
  )

  if (!feature.value) {
    await setFeatureGrant(context, ORGANIZATIONS_FLAG, {
      userId,
      effect: 'allow',
    })
  }

  if (permanentGrants.length > 0) {
    return
  }

  await setFeatureGrant(context, ORGANIZATIONS_CREATE_FLAG, {
    userId,
    effect: 'allow',
  })
}
