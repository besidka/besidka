import { parseModelSelection } from '#shared/utils/model-selection'

/**
 * Preselects a model that the keys of the open space can run when the person
 * never picked one and the default model's provider has no saved key
 * (BES-542). Runs once per mount, after the key summary loads, and again when
 * the features bring another default of the site (BES-797) or other free
 * models (BES-801). It never overrides a choice of the person, but it does
 * pick again when the stored model is one of its own, because the last pick
 * may be for another space (BES-795). When the organization does not allow the
 * choice of the person, the pick only stands in for it here and the choice
 * stays saved.
 */
export function useStarterModel() {
  const { defaultChatModelId, builtInChatModelId } = useDefaultModels()
  const prefStorage = usePreferenceStorage()
  const standInModel = useStandInModel()
  const { modelLimits, isModelAllowed } = useSpacePolicy()
  const { savedKeyProviderIds, isPaidByOrganization } = useUserKeys()
  const { freeChatModelKeys } = useFreeAccess()
  const appliedChoice = shallowRef<string | null>(null)

  /** No pick means that the default works here, if it is allowed at all. */
  function getAllowedDefault(modelId: string): string | null {
    return isModelAllowed({ modelId }) ? modelId : null
  }

  watch([
    savedKeyProviderIds,
    defaultChatModelId,
    freeChatModelKeys,
  ], ([keyProviderIds, defaultModelId, freeModelKeys]) => {
    const choice = [defaultModelId, ...freeModelKeys].join('\n')

    if (!keyProviderIds || appliedChoice.value === choice) {
      return
    }

    appliedChoice.value = choice

    const starterKey = pickStarterModelId(
      defaultModelId,
      keyProviderIds,
      keyProviderIds.filter(isPaidByOrganization),
      modelLimits.value,
      builtInChatModelId,
      freeModelKeys,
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
