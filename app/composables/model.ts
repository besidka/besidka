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

export function useUserModel() {
  const { defaultModel } = useRuntimeConfig().public
  const prefStorage = usePreferenceStorage()

  const selection = customRef<ModelSelection>((track, trigger) => ({
    get() {
      track()

      const parsed = parseModelSelection(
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
