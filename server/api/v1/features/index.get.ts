import type {
  ClientFeaturesPayload,
  ClientFeatureState,
} from '#shared/types/features.d'
import type { FeatureKey } from '#shared/utils/features/registry'
import { defineEventHandler } from 'nuxt/server'
import {
  FEATURE_KEYS,
  FEATURE_REGISTRY,
} from '#shared/utils/features/registry'
import { useFeatureContext } from '~~/server/utils/features/context'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'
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

  for (const key of clientFeatureKeys) {
    const resolution = await evaluateFeature(key, context)

    features[key] = {
      enabled: resolution.value,
      active: isFeatureActive(key, resolution, context.userState),
      variant: resolution.value ? resolution.variant : null,
    }
  }

  const canUseOrganizations = features.organizations?.active === true
  const memberships = context.userId === null
    ? []
    : await listOrganizationMemberships(useDb(), context.userId)
  const spaces = canUseOrganizations
    ? memberships.map(toOrganizationSummary)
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
    spaces,
    activeSpaceId: spaces.find(space => space.id === savedSpaceId)?.id ?? null,
  }

  return payload
})
