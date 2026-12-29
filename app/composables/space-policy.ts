import type { ClientSpace } from '#shared/types/features.d'
import type { GatewayId } from '#shared/types/gateways.d'
import type {
  ModelLimits,
  PricedModelInput,
} from '#shared/utils/allowed-models'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OffTools } from '#shared/utils/tool-switches'
import {
  isAllowedModel,
  readAllowedModelKey,
} from '#shared/utils/allowed-models'
import { resolveGatewayLimitTier } from '#shared/utils/gateway-pricing'
import { providerMeta } from '#shared/utils/provider-meta'
import { NO_OFF_TOOLS, readOffTools } from '#shared/utils/tool-switches'

/** Pages about the person or about managing an organization. */
const PERSONAL_PATH_PATTERN = /^\/(profile|organizations)(\/|$)/

export function readModelLimits(space: ClientSpace): ModelLimits {
  const { allowedModels, hiddenProviders, highestPrice, offFeatures } = space

  return {
    allowedModels: allowedModels ? new Set(allowedModels) : null,
    hiddenProviders: new Set(hiddenProviders),
    highestPrice,
    offTools: readOffTools(groupKey => offFeatures.includes(groupKey)),
  }
}

/**
 * What the organization of the open space allows (BES-763). It is null in
 * the personal space and on the pages of the profile, where a person manages
 * their own things. Everything here only shapes the page: the server refuses
 * the request on its own.
 */
export function useSpacePolicy() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const { currentRoute } = useRouter()
  const gatewayCatalogs = useGatewayCatalogCache()

  const space = computed<ClientSpace | null>(() => {
    if (
      !spaceId.value
      || PERSONAL_PATH_PATTERN.test(currentRoute.value.path)
    ) {
      return null
    }

    return features.value?.spaces.find(({ id }) => {
      return id === spaceId.value
    }) ?? null
  })

  /** Web search, image generation and High reasoning (BES-856). */
  const offTools = computed<OffTools>(() => {
    return modelLimits.value?.offTools ?? NO_OFF_TOOLS
  })

  /** Null in the personal space, which allows every model. */
  const modelLimits = computed<ModelLimits | null>(() => {
    return space.value ? readModelLimits(space.value) : null
  })

  function isFeatureGroupOff(groupKey: OrganizationFeatureGroupKey): boolean {
    return space.value?.offFeatures.includes(groupKey) ?? false
  }

  /** Turned off by the site admin, so the organization cannot change it. */
  function isFeatureGroupBlocked(
    groupKey: OrganizationFeatureGroupKey,
  ): boolean {
    return space.value?.blockedFeatures.includes(groupKey) ?? false
  }

  /** Takes the id of a provider or a gateway. */
  function isProviderHidden(providerOrGatewayId: string): boolean {
    const keyProviderId = providerMeta[providerOrGatewayId]?.keyProviderId

    return Boolean(keyProviderId)
      && modelLimits.value?.hiddenProviders.has(keyProviderId!) === true
  }

  /** Members can choose at least one model of it, as far as is known here. */
  function isGatewayAllowed(gatewayId: GatewayId): boolean {
    const allowedModels = modelLimits.value?.allowedModels

    if (isProviderHidden(gatewayId)) {
      return false
    }

    return !allowedModels || [...allowedModels].some((key) => {
      return readAllowedModelKey(key).gatewayId === gatewayId
    })
  }

  /**
   * The price of a gateway's model, and what the model does, is in the list
   * of the gateway. Until that list is here neither counts, or a saved
   * model would change for a moment on every page load.
   */
  function isModelAllowed(model: PricedModelInput): boolean {
    const limits = modelLimits.value
    const { gatewayId, modelId } = model

    const needsList = gatewayId
      && model.priceTier === undefined
      && (limits?.highestPrice || limits?.offTools.size)

    if (!needsList) {
      return isAllowedModel(limits, model)
    }

    const catalog = gatewayCatalogs.value[gatewayId]

    if (!catalog) {
      return isAllowedModel({ ...limits!, highestPrice: null }, model)
    }

    const listed = catalog.find(({ id }) => id === modelId)

    return isAllowedModel(limits, {
      ...model,
      priceTier: listed ? resolveGatewayLimitTier(listed, catalog) : null,
      listed: listed ?? null,
    })
  }

  return {
    space,
    modelLimits,
    offTools,
    isFeatureGroupOff,
    isFeatureGroupBlocked,
    isProviderHidden,
    isGatewayAllowed,
    isModelAllowed,
  }
}
