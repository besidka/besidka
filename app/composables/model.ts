import type { ModelSelection } from '#shared/types/model-selection.d'
import type { Model } from '#shared/types/providers.d'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { getStarterModelId } from '~/utils/starter-model'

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
 * The model that takes over a saved model that can no longer be used: the one
 * the provider replaced it with, else the starter model of the same provider,
 * whose key the user most likely has. The default is left for an id that is
 * not in the catalog any more. The provider's first model is not used because
 * it can be the most expensive one.
 */
function getFallbackModelId(modelId: string): string | null {
  const { model, provider } = getModel(modelId)

  return getReplacementModelId(model) ?? getStarterModelId(provider?.id)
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
            modelId: getFallbackModelId(parsed.modelId)
              ?? defaultModel as string,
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
