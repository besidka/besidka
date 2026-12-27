import type {
  FeatureEvaluationConfig,
  FeatureRules,
  FeatureUserState,
} from '~~/server/utils/features/provider'
import { ORGANIZATIONS_FLAG } from '#shared/utils/organizations'
import {
  FEATURE_BUCKET_COUNT,
  evaluateFeature,
  getFeatureEvaluationConfig,
  readFeatureRules,
} from '~~/server/utils/features/evaluate'

const NEW_PERSON: FeatureUserState = {
  userId: 0,
  email: null,
  emailVerified: true,
  twoFactorEnabled: false,
  roles: [],
  grants: {},
  optIns: {},
}

/**
 * Whether somebody without an account would have organizations right after
 * they get one (BES-767). A rollout to a part of the people counts as no: it
 * goes by the id of the account, which does not exist yet.
 */
export async function isOpenToNewPeople(
  rules: FeatureRules,
  config: FeatureEvaluationConfig,
): Promise<boolean> {
  const resolution = await evaluateFeature(ORGANIZATIONS_FLAG, {
    rules,
    config,
    userState: NEW_PERSON,
  })

  if (resolution.reason === 'ROLLOUT') {
    return (rules[ORGANIZATIONS_FLAG]?.rolloutBps ?? 0) >= FEATURE_BUCKET_COUNT
  }

  return resolution.value
}

export async function canNewPersonUseOrganizations(
  db: ReturnType<typeof useDb>,
): Promise<boolean> {
  return await isOpenToNewPeople(
    await readFeatureRules(db),
    getFeatureEvaluationConfig(),
  )
}
