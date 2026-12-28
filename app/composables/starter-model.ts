import { parseModelSelection } from '#shared/utils/model-selection'

/**
 * Preselects a model that the keys of the open space can run when the person
 * never picked one and the default model's provider has no saved key
 * (BES-542). Runs once per mount, after the key summary loads, and again when
 * the features bring another default of the site (BES-797). It never
 * overrides a choice of the person, but it does pick again when the stored
 * model is one of its own, because the last pick may be for another space
 * (BES-795). When the organization does not allow the choice of the person,
 * the pick only stands in for it here and the choice stays saved.
 */
export function useStarterModel() {
  const { defaultChatModelId, builtInChatModelId } = useDefaultModels()
  const prefStorage = usePreferenceStorage()
  const standInModel = useStandInModel()
  const { modelLimits, isModelAllowed } = useSpacePolicy()
  const { savedKeyProviderIds, isPaidByOrganization } = useUserKeys()
  const appliedDefaultId = shallowRef<string | null>(null)

  /** No pick means that the default works here, if it is allowed at all. */
  function getAllowedDefault(modelId: string): string | null {
    return isModelAllowed({ modelId }) ? modelId : null
  }

  watch([
    savedKeyProviderIds,
    defaultChatModelId,
  ], ([keyProviderIds, defaultModelId]) => {
    if (!keyProviderIds || appliedDefaultId.value === defaultModelId) {
      return
    }

    appliedDefaultId.value = defaultModelId

    const starterKey = pickStarterModelId(
      defaultModelId,
      keyProviderIds,
      keyProviderIds.filter(isPaidByOrganization),
      modelLimits.value,
      builtInChatModelId,
    )

    if (!modelLimits.value) {
      standInModel.value = null
    } else {
      standInModel.value = starterKey ?? getAllowedDefault(defaultModelId)
    }

    const stored = prefStorage.getItem('model')

    if (stored !== null && !isStarterSelection(stored)) {
      return
    }

    if (starterKey) {
      prefStorage.setItem('model', serializeStarterSelection(
        parseModelSelection(starterKey, starterKey),
      ))
    } else if (stored !== null) {
      prefStorage.removeItem('model')
    }
  }, { immediate: true })
}
