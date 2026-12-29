import type { FeatureKey } from '#shared/utils/features/registry'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OffOfferTools } from '#shared/utils/site-offer-tools'
import type { OffTools } from '#shared/utils/tool-switches'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { ORGANIZATION_FEATURE_GROUPS } from '#shared/utils/organization-features'
import {
  NO_OFF_OFFER_TOOLS,
  OFFER_TOOL_KEYS,
  getOfferToolLabel,
  withOffOfferReasoning,
} from '#shared/utils/site-offer-tools'

/**
 * What does not work with the picked model, because it is free and its offer
 * turned it off (BES-863). It only shapes the message field: the server
 * decides about each request.
 */
export function useFreeModelTools() {
  const { selection, gatewayModel } = useSelectedModelInfo()
  const { features } = useFeatures()
  const { hasKeyForProvider } = useUserKeys()
  const { isFreeChatModel } = useFreeAccess()
  const { offTools: spaceOffTools } = useSpacePolicy()
  const featureStates = new Map(OFFER_TOOL_KEYS
    .flatMap<FeatureKey>(key => ORGANIZATION_FEATURE_GROUPS[key].flags)
    .map(flag => [flag, useFeature(flag)] as const))

  const offOfferTools = computed<OffOfferTools>(() => {
    const current = selection.value
    const { modelId } = current
    const gatewayId = current.source === 'gateway' ? current.gatewayId : null
    const payerId = gatewayId ?? getModel(modelId).provider?.id

    if (
      !payerId
      || hasKeyForProvider(payerId)
      || !isFreeChatModel({ gatewayId, modelId })
    ) {
      return NO_OFF_OFFER_TOOLS
    }

    const key = gatewayId
      ? toAllowedModelKey({ gatewayId, modelId })
      : modelId

    return new Set(features.value?.freeModelOffTools?.[key])
  })

  /** Together with what the organization of the open space turned off. */
  const offTools = computed<OffTools>(() => {
    return withOffOfferReasoning(spaceOffTools.value, offOfferTools.value)
  })

  function isOffWithFreeModel(key: OrganizationFeatureGroupKey): boolean {
    return offOfferTools.value.has(key)
  }

  /** Whether the person would have it here with another key. */
  function isKnownToPerson(key: OrganizationFeatureGroupKey): boolean {
    const { flags } = ORGANIZATION_FEATURE_GROUPS[key]
    const { model } = getModel(selection.value.modelId)
    const listed = gatewayModel.value

    if (flags.length > 0 && !flags.some((flag) => {
      return featureStates.get(flag)?.value.active
    })) {
      return false
    }

    switch (key) {
      case 'web-search':
        return Boolean(listed?.supportsWebSearch)
          || model?.tools.includes('web_search') === true
      case 'image-generation':
        return model?.tools.includes('image_generation') === true
      case 'code-execution':
        return model?.tools.includes('code_execution') === true
      case 'high-reasoning':
        return !spaceOffTools.value.has('high-reasoning') && (
          listed?.supportsReasoning === true
          || Boolean(model?.reasoning)
        )
      default:
        return true
    }
  }

  /** For the sentence "This free model works without ...". */
  const missingToolLabels = computed<string[]>(() => {
    return [...offOfferTools.value]
      .filter(isKnownToPerson)
      .map((key) => {
        return key === 'web-search'
          ? 'its built-in web search'
          : getOfferToolLabel(key)
      })
  })

  return { missingToolLabels, offTools, isOffWithFreeModel }
}
