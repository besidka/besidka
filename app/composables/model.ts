import type { ModelSelection } from '#shared/types/model-selection.d'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { getStarterModelId } from '~/utils/starter-model'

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

/**
 * The model that `useStarterModel()` found for a space whose organization
 * does not allow the saved one. A key of `shared/utils/allowed-models.ts`.
 */
export function useStandInModel() {
  return useState<string | null>('stand-in-model', () => null)
}

/**
 * The model the next send uses: the open chat's own model when it has one
 * (`useOpenChatModel()`), the user's global preference otherwise. A pick
 * writes both. A model that the organization of the open space does not allow
 * gives way to one that it does, because the server would refuse it. The
 * preference stays for the other spaces.
 */
export function useUserModel() {
  const { defaultChatModelId } = useDefaultModels()
  const prefStorage = usePreferenceStorage()
  const {
    selection: openChatSelection,
    pick: pickForOpenChat,
  } = useOpenChatModelState()

  const standInModel = useStandInModel()
  const { modelLimits, isModelAllowed } = useSpacePolicy()

  function readSavedSelection(): ModelSelection {
    const parsed = openChatSelection.value ?? parseModelSelection(
      prefStorage.getItem('model'),
      defaultChatModelId.value,
    )

    if (parsed.source === 'provider') {
      const { model } = getModel(parsed.modelId)

      if (!model || isModelLegacy(model)) {
        return {
          source: 'provider',
          modelId: getFallbackModelId(parsed.modelId)
            ?? defaultChatModelId.value,
        }
      }
    }

    return parsed
  }

  const selection = customRef<ModelSelection>((track, trigger) => ({
    get() {
      track()

      const saved = readSavedSelection()

      if (isModelAllowed(saved)) {
        return saved
      }

      const allowedKey = standInModel.value
        ?? [...modelLimits.value?.allowedModels ?? []][0]

      return allowedKey ? parseModelSelection(allowedKey, allowedKey) : saved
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
