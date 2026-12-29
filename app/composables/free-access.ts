import type { AllowedModelInput } from '#shared/utils/allowed-models'
import {
  readAllowedModelKey,
  toAllowedModelKey,
} from '#shared/utils/allowed-models'

/**
 * What the site pays for in the open space (BES-801). It arrives with the
 * features, so no request of its own is needed. It only shapes the page: the
 * server decides about each request, and an own key always comes first there.
 */
export function useFreeAccess() {
  const { features } = useFeatures()
  const spaceId = useSpaceId()
  const { isModelAllowed } = useSpacePolicy()

  /**
   * The keys of `toAllowedModelKey`, in the order of the site admin. Empty in
   * an organization that does not let its chats run on the keys of the site.
   */
  const freeChatModelKeys = computed<string[]>(() => {
    const isOff = Boolean(spaceId.value)
      && features.value?.spaces?.find(({ id }) => {
        return id === spaceId.value
      })?.allowsFreeModels !== true

    return isOff ? [] : features.value?.freeModels?.chat ?? []
  })

  /** The exact model: the site does not pay for the one that replaces it. */
  function isFreeChatModel({ gatewayId, modelId }: AllowedModelInput): boolean {
    return freeChatModelKeys.value.includes(
      gatewayId ? toAllowedModelKey({ gatewayId, modelId }) : modelId,
    )
  }

  /** Whether a chat can start here without any other key. */
  const hasFreeChatModel = computed<boolean>(() => {
    return freeChatModelKeys.value.some((key) => {
      return isModelAllowed(readAllowedModelKey(key))
    })
  })

  return {
    freeChatModelKeys,
    hasFreeChatModel,
    isFreeChatModel,
  }
}
