import type {
  ClientFeaturesPayload,
  ClientFeatureState,
  ClientSpace,
} from '#shared/types/features.d'
import type { FeatureKey } from '#shared/utils/features/registry'
import { defineEventHandler } from 'nuxt/server'
import {
  FEATURE_KEYS,
  FEATURE_REGISTRY,
} from '#shared/utils/features/registry'
import { ORGANIZATION_FEATURE_GROUP_KEYS } from '#shared/utils/organization-features'
import type { FeatureResolution } from '~~/server/utils/features/provider'
import type { OrganizationMembership } from '~~/server/utils/organizations/queries'
import {
  isFeatureGroupOff,
  toOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { useFeatureContext } from '~~/server/utils/features/context'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'
import { isOpenToNewPeople } from '~~/server/utils/organizations/new-person'
import {
  listOrganizationMemberships,
  toOrganizationSummary,
} from '~~/server/utils/organizations/queries'

const clientFeatureKeys = FEATURE_KEYS.filter((key) => {
  return FEATURE_REGISTRY[key].exposeToClient
})

export default defineEventHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const context = await useFeatureContext(event)
  const features: Partial<Record<FeatureKey, ClientFeatureState>> = {}
  const resolutions = new Map<FeatureKey, FeatureResolution>()

  for (const key of clientFeatureKeys) {
    const resolution = await evaluateFeature(key, context)

    resolutions.set(key, resolution)
    features[key] = {
      enabled: resolution.value,
      active: isFeatureActive(key, resolution, context.userState, null),
      variant: resolution.value ? resolution.variant : null,
    }
  }

  function toClientSpace(membership: OrganizationMembership): ClientSpace {
    const policy = toOrganizationPolicy(membership)
    const activeFeatures: ClientSpace['activeFeatures'] = {}

    for (const [key, resolution] of resolutions) {
      const isActive = isFeatureActive(
        key,
        resolution,
        context.userState,
        policy,
      )

      if (isActive !== features[key]?.active) {
        activeFeatures[key] = isActive
      }
    }

    return {
      ...toOrganizationSummary(membership),
      activeFeatures,
      offFeatures: ORGANIZATION_FEATURE_GROUP_KEYS.filter((groupKey) => {
        return isFeatureGroupOff(policy, groupKey)
      }),
      blockedFeatures: [...policy.blockedFeatures],
      allowedModels: policy.allowedModels ? [...policy.allowedModels] : null,
    }
  }

  const canUseOrganizations = features.organizations?.active === true
  const memberships = context.userId === null
    ? []
    : await listOrganizationMemberships(useDb(), context.userId)
  const spaces = canUseOrganizations
    ? memberships
      .filter(membership => membership.suspendedAt === null)
      .map(membership => toClientSpace(membership))
    : []
  const session = spaces.length > 0 ? await useUserSession() : null
  const { activeOrganizationId } = (session?.session ?? {}) as {
    activeOrganizationId?: string | number | null
  }
  const savedSpaceId = String(activeOrganizationId ?? '')
  const payload: ClientFeaturesPayload = {
    features,
    isAdmin: context.isAdmin,
    hasOrganizations: canUseOrganizations || memberships.length > 0,
    isCompanySignInOpen: await isOpenToNewPeople(context.rules, context.config),
    spaces,
    activeSpaceId: spaces.find(space => space.id === savedSpaceId)?.id ?? null,
  }

  return payload
})
