/**
 * Preselects a model the user's keys can run when they never picked one and
 * the default model's provider has no saved key (BES-542). Runs once per
 * mount, after the key summary loads, and never overrides a stored choice.
 */
export function useStarterModel() {
  const { defaultModel } = useRuntimeConfig().public
  const prefStorage = usePreferenceStorage()
  const { userModel } = useUserModel()
  const { savedKeyProviderIds, isPaidByOrganization } = useUserKeys()
  const isApplied = shallowRef<boolean>(false)

  watch(savedKeyProviderIds, (keyProviderIds) => {
    if (isApplied.value || !keyProviderIds) {
      return
    }

    isApplied.value = true

    if (prefStorage.getItem('model') !== null) {
      return
    }

    const starterModelId = pickStarterModelId(
      defaultModel as string,
      keyProviderIds,
      keyProviderIds.filter(isPaidByOrganization),
    )

    if (starterModelId && starterModelId !== userModel.value) {
      userModel.value = starterModelId
    }
  }, { immediate: true })
}
