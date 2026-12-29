import type { FreeUse } from '~/types/free-models'
import type { FreeModelLists } from '~/utils/free-models'
import type { AllowedModelInput } from '#shared/utils/allowed-models'
import type { FreeModelBanner } from '#shared/utils/site-offers'
import { readAllowedModelKey } from '#shared/utils/allowed-models'

/**
 * What the site pays for in the open space (BES-801, BES-804). It arrives with
 * the features, so no request of its own is needed. It only shapes the page:
 * the server decides about each request, and an own key always comes first
 * there.
 */
export function useFreeAccess() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const { isModelAllowed } = useSpacePolicy()
  const { hasKeyForProvider } = useUserKeys()

  /** Null in an organization that keeps its chats off the keys of the site. */
  const lists = computed<Partial<FreeModelLists> | null>(() => {
    const isOff = Boolean(spaceId.value)
      && features.value?.spaces?.find(({ id }) => {
        return id === spaceId.value
      })?.allowsFreeModels !== true

    return isOff ? null : features.value
  })

  /**
   * The keys of `toAllowedModelKey`, in the order of the site admin, without
   * the models whose limit of today is reached.
   */
  const freeChatModelKeys = computed<string[]>(() => {
    return lists.value?.freeModels?.chat ?? []
  })

  const usedUpChatModelKeys = computed<string[]>(() => {
    return lists.value?.usedUpFreeModels?.chat ?? []
  })

  const freeModelBanners = computed<FreeModelBanner[]>(() => {
    return lists.value?.freeModelBanners ?? []
  })

  /** Also while the limit of today is reached: it needs no key tomorrow. */
  function isFreeChatModel(model: AllowedModelInput): boolean {
    return readFreeUse(lists.value, model) !== null
  }

  /** Null as soon as another key pays for the model here. */
  function getFreeUse(model: AllowedModelInput): FreeUse | null {
    const payerId = getModelPayerId(model)

    return payerId && !hasKeyForProvider(payerId)
      ? readFreeUse(lists.value, model)
      : null
  }

  const usableFreeModels = computed<AllowedModelInput[]>(() => {
    return [...freeChatModelKeys.value, ...usedUpChatModelKeys.value]
      .map(readAllowedModelKey)
      .filter(isModelAllowed)
  })

  /** What the marks of the picker show: no other key pays for these. */
  const shownFreeModels = computed<AllowedModelInput[]>(() => {
    return usableFreeModels.value.filter(model => getFreeUse(model) !== null)
  })

  /** Whether a chat can start here without any other key. */
  const hasFreeChatModel = computed<boolean>(() => {
    return usableFreeModels.value.length > 0
  })

  /** Every free model that is left has reached its limit of today. */
  const isFreeUseOver = computed<boolean>(() => {
    return hasFreeChatModel.value && usableFreeModels.value.every((model) => {
      return readFreeUse(lists.value, model)?.isUsedUp === true
    })
  })

  return {
    freeChatModelKeys,
    usedUpChatModelKeys,
    freeModelBanners,
    shownFreeModels,
    hasFreeChatModel,
    isFreeUseOver,
    isFreeChatModel,
    getFreeUse,
  }
}
