import type { ModelSelection } from '#shared/types/model-selection.d'
import type { Model } from '#shared/types/providers.d'
import { isModelLegacy } from '#shared/utils/model-lifecycle'

function getReplacementModelId(model: Model | null): string | null {
  if (!model?.replacedBy) {
    return null
  }

  const { model: replacement } = getModel(model.replacedBy)

  if (!replacement || isModelLegacy(replacement)) {
    return null
  }

  return replacement.id
}

/**
 * The model the next send uses: the open chat's own model when it has one
 * (`useOpenChatModel()`), the user's global preference otherwise. A pick
 * writes both.
 */
export function useUserModel() {
  const { defaultModel } = useRuntimeConfig().public
  const prefStorage = usePreferenceStorage()
  const {
    selection: openChatSelection,
    pick: pickForOpenChat,
  } = useOpenChatModelState()

  const selection = customRef<ModelSelection>((track, trigger) => ({
    get() {
      track()

      const parsed = openChatSelection.value ?? parseModelSelection(
        prefStorage.getItem('model'),
        defaultModel as string,
      )

      if (parsed.source === 'provider') {
        const { model } = getModel(parsed.modelId)

        if (!model || isModelLegacy(model)) {
          return {
            source: 'provider',
            modelId: getReplacementModelId(model) ?? defaultModel as string,
          }
        }
      }

      return parsed
    },
    set(value) {
      prefStorage.setItem('model', serializeModelSelection(value))
      pickForOpenChat(value)
      trigger()
    },
  }))

  const userModel = computed<string>({
    get() {
      return selection.value.modelId
    },
    set(value) {
      selection.value = { source: 'provider', modelId: value }
    },
  })

  return {
    selection,
    userModel,
  }
}
