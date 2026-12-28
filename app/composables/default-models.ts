import type { DefaultModels } from '#shared/utils/default-models'

/**
 * The models for a person who picked none (BES-797). A site admin sets them on
 * `/admin/default-models` and they arrive with the features, so no request of
 * their own is needed. A task without one keeps the default in the code.
 */
export function useDefaultModels() {
  const builtInChatModelId = useRuntimeConfig().public.defaultModel as string
  const { features } = useFeatures()

  const defaultModels = computed<DefaultModels>(() => {
    return features.value?.defaultModels ?? {}
  })

  const defaultChatModelId = computed<string>(() => {
    return defaultModels.value.chat ?? builtInChatModelId
  })

  return {
    defaultModels,
    defaultChatModelId,
    builtInChatModelId,
  }
}
