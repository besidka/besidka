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
import { setOrganizationFeatureStates } from '~~/server/utils/organizations/policy-store'

const bodySchema = z.strictObject({
  feature: z.union([
    z.enum(ORGANIZATION_FEATURE_GROUP_KEYS).transform(key => [key]),
    z.array(z.enum(ORGANIZATION_FEATURE_GROUP_KEYS)).min(1)
      .transform(keys => [...new Set(keys)]),
  ]),
  state: z.enum(ORGANIZATION_FEATURE_STATES),
})

/**
 * Turns one group of features off, back on, or on for everyone. The last one
 * spends money without asking the member, so only a group with a Labs part
 * has it, and only while the organization pays for every request. A list of
 * groups changes all of them at once, or none.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { feature: features, state } = body.data
  const db = useDb()

  const policy = await loadOrganizationPolicy(db, change.organizationId)

  const blockedFeature = features.find((feature) => {
    return policy?.blockedFeatures.has(feature)
  })

  if (policy && blockedFeature) {
    throw createFeatureGroupOffError(policy, blockedFeature)
  }

  if (state === 'on') {
    const withoutLabs = features.find((feature) => {
      return !ORGANIZATION_FEATURE_GROUPS[feature].labs
    })

    if (withoutLabs) {
      const { title } = ORGANIZATION_FEATURE_GROUPS[withoutLabs]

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

  await setOrganizationFeatureStates(db, change, features, state)
  logOrganizationPolicyChange(
    event,
    change,
    state === 'off'
      ? 'feature-off'
      : state === 'on' ? 'feature-on' : 'feature-allowed',
    { feature: features.join(',') },
  )

  return { features, state }
})
