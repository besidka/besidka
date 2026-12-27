import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
  ORGANIZATION_FEATURE_STATES,
} from '#shared/utils/organization-features'
import {
  createFeatureGroupOffError,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { setOrganizationFeatureState } from '~~/server/utils/organizations/policy-store'

/**
 * Turns one group of features off, back on, or on for everyone. The last one
 * spends money without asking the member, so only a group with a Labs part
 * has it, and only while the organization pays for every request.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readValidatedBody(event, z.strictObject({
    feature: z.enum(ORGANIZATION_FEATURE_GROUP_KEYS),
    state: z.enum(ORGANIZATION_FEATURE_STATES),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { feature, state } = body.data
  const db = useDb()

  const policy = await loadOrganizationPolicy(db, change.organizationId)

  if (policy?.blockedFeatures.has(feature)) {
    throw createFeatureGroupOffError(policy, feature)
  }

  if (state === 'on') {
    const { labs, title } = ORGANIZATION_FEATURE_GROUPS[feature]

    if (!labs) {
      throw createError({
        message: `${title} cannot be turned on for everyone`,
        status: 400,
        why: 'Each member turns it on for themselves.',
      })
    }

    if (!policy?.isPaidByOrganization) {
      throw createError({
        message: 'Members can use their own keys here',
        status: 409,
        why: 'The organization cannot turn on what a member would pay for.',
        fix: 'Turn off members\' own keys on the Keys page first.',
      })
    }
  }

  await setOrganizationFeatureState(db, change, feature, state)
  logOrganizationPolicyChange(
    event,
    change,
    state === 'off'
      ? 'feature-off'
      : state === 'on' ? 'feature-on' : 'feature-allowed',
    { feature },
  )

  return { feature, state }
})
