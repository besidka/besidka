import type {
  ClientFeaturesPayload,
  ClientFeatureState,
  ClientSpace,
} from '#shared/types/features.d'
import type { FeatureKey } from '#shared/utils/features/registry'
import type { PersonColors } from '#shared/utils/color-themes'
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
import { toUsableDefaultModels } from '#shared/utils/default-models'
import { ORGANIZATION_FEATURE_GROUP_KEYS } from '#shared/utils/organization-features'
import { providers } from '~~/providers'
import type { FeatureResolution } from '~~/server/utils/features/provider'
import type { OrganizationMembership } from '~~/server/utils/organizations/queries'
import { readOrganizationColors } from '~~/server/utils/organizations/appearance'
import {
  isFeatureGroupOff,
  toOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { useFeatureContext } from '~~/server/utils/features/context'
import {
  evaluateFeature,
  isFeatureActive,
} from '~~/server/utils/features/evaluate'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { listFreeModelsForPerson } from '~~/server/utils/site/free-models'
import { loadSiteSnapshot } from '~~/server/utils/site/snapshot'
import { isOpenToNewPeople } from '~~/server/utils/organizations/new-person'
import {
  listOrganizationMemberships,
  toOrganizationSummary,
} from '~~/server/utils/organizations/queries'

const clientFeatureKeys = FEATURE_KEYS.filter((key) => {
  return FEATURE_REGISTRY[key].exposeToClient
})

const DEFAULT_COLORS: PersonColors = {
  colorTheme: DEFAULT_COLOR_THEME_CHOICE,
  hasOwnColorTheme: false,
}

async function readPersonColors(userId: number): Promise<PersonColors> {
  const settings = await useDb().query.userSettings.findFirst({
    where: { userId },
    columns: { colorTheme: true },
  })

  const colorTheme = parseColorThemeChoice(settings?.colorTheme)

  return colorTheme
    ? { colorTheme, hasOwnColorTheme: true }
    : DEFAULT_COLORS
}

export default defineEventHandler(async (event) => {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const [context, snapshot] = await Promise.all([
    useFeatureContext(event),
    loadSiteSnapshot(useRequestLogger(event)),
  ])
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

  const areColorThemesActive = features[COLOR_THEMES_FEATURE_KEY]?.active
    === true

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
      hiddenProviders: [...policy.hiddenProviders],
      highestPrice: policy.highestPrice,
      allowsFreeModels: membership.allowsSiteKeys === true,
      ...readOrganizationColors(areColorThemesActive ? membership : null),
    }
  }

  const canUseOrganizations = features.organizations?.active === true
  const [memberships, personColors] = context.userId === null
    ? [[], { colorTheme: null, hasOwnColorTheme: false }]
    : await Promise.all([
      listOrganizationMemberships(useDb(), context.userId),
      areColorThemesActive
        ? readPersonColors(context.userId)
        : DEFAULT_COLORS,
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
    ...personColors,
    activeSpaceId: spaces.find(space => space.id === savedSpaceId)?.id ?? null,
    defaultModels: toUsableDefaultModels(providers, snapshot.defaultModels),
    freeModels: await listFreeModelsForPerson(context, snapshot.offers),
  }

  return payload
})
