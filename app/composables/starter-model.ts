import { parseModelSelection } from '#shared/utils/model-selection'

const READY_TIMEOUT_MS = 5_000

/**
 * Whether the model of the next message is settled for the open space: until
 * the keys and the free models are known it can still be a default that
 * nothing pays for here (BES-804).
 */
export function useStarterModelReadiness() {
  const spaceId = useSpaceId()
  const readySpace = useState<string | null>(
    'starter-model:ready-space',
    () => null,
  )

  const currentSpace = computed<string>(() => spaceId.value ?? 'personal')
  const isReady = computed<boolean>(() => {
    return readySpace.value === currentSpace.value
  })

  function markReady(): void {
    readySpace.value = currentSpace.value
  }

  /** Gives up after a while, so a slow list of keys never blocks a chat. */
  async function waitUntilReady(): Promise<void> {
    await until(isReady).toBe(true, {
      timeout: READY_TIMEOUT_MS,
      throwOnTimeout: false,
    })
  }

  return { isReady, markReady, waitUntilReady }
}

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
  const {
    savedKeyProviderIds,
    hasModelKey,
    isPaidByOrganization,
    error: keysError,
  } = useUserKeys()
  const { features } = useFeatures()
  const { freeChatModelKeys, usedUpChatModelKeys } = useFreeAccess()
  const { markReady } = useStarterModelReadiness()
  const appliedChoice = shallowRef<string | null>(null)

  /** No pick means that the default works here, if it is allowed at all. */
  function getAllowedDefault(modelId: string): string | null {
    return isModelAllowed({ modelId }) ? modelId : null
  }

  /**
   * Without any key a free model stays selected after its limit of today: the
   * default needs a key as well, and its error would ask for the wrong one.
   */
  const starterFreeModelKeys = computed<string[]>(() => {
    return hasModelKey.value
      ? freeChatModelKeys.value
      : [...freeChatModelKeys.value, ...usedUpChatModelKeys.value]
  })

  watch([
    savedKeyProviderIds,
    defaultChatModelId,
    starterFreeModelKeys,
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

  watch([savedKeyProviderIds, keysError, features], () => {
    if (features.value && (savedKeyProviderIds.value || keysError.value)) {
      markReady()
    }
  }, { immediate: true })
}
