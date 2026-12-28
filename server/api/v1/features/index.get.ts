import type {
  ClientFeaturesPayload,
  ClientFeatureState,
  ClientSpace,
} from '#shared/types/features.d'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { defineEventHandler } from 'nuxt/server'
import {
  COLOR_THEMES_FEATURE_KEY,
  DEFAULT_COLOR_THEME_CHOICE,
  parseColorThemeChoice,
} from '#shared/utils/color-themes'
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

async function readColorTheme(userId: number): Promise<ColorThemeChoice> {
  const settings = await useDb().query.userSettings.findFirst({
    where: { userId },
    columns: { colorTheme: true },
  })

  return parseColorThemeChoice(settings?.colorTheme)
    ?? DEFAULT_COLOR_THEME_CHOICE
}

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
  const [memberships, colorTheme] = context.userId === null
    ? [[], null]
    : await Promise.all([
      listOrganizationMemberships(useDb(), context.userId),
      features[COLOR_THEMES_FEATURE_KEY]?.active
        ? readColorTheme(context.userId)
        : DEFAULT_COLOR_THEME_CHOICE,
    ])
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
    colorTheme,
    activeSpaceId: spaces.find(space => space.id === savedSpaceId)?.id ?? null,
  }

  return payload
})
