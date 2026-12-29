import type { GatewayId } from '#shared/types/gateways.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import {
  hasNativeResearchSearch,
  isCustomResearchGatewayModel,
  isCustomResearchModel,
  isHostedResearchSearch,
  RESEARCH_KEY_SEARCH_PROVIDERS,
  resolveResearchReasoning,
} from '#shared/utils/research-custom'

export interface CustomResearchModelRequest {
  model: string
  gateway?: GatewayId
}

/**
 * The "Deep research" switch of the composer: the next message starts a
 * custom research run on the picked model. It is off again once the run has
 * started, so a follow-up question never starts a second paid run.
 */
export function useComposerDeepResearch() {
  const isRequested = useState<boolean>(
    'composer:deep-research',
    () => false,
  )
  const feature = useFeature('research.custom')
  const { selection, gatewayModel } = useSelectedModelInfo()
  const { hasKeyForProvider } = useUserKeys()
  const { offTools, isOffWithFreeModel } = useFreeModelTools()
  const { holdsGoogleData } = useGoogleDataRecipientReason()

  const isModelSupported = computed<boolean>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return !!gatewayModel.value
        && isCustomResearchGatewayModel(gatewayModel.value)
    }

    const { model } = getModel(current.modelId)

    return !!model && isCustomResearchModel(model)
  })

  const isOffered = computed<boolean>(() => {
    return feature.value.active
      && isModelSupported.value
      && !isOffWithFreeModel('research')
  })

  /** The model's provider searches itself, so no search key is needed. */
  const hasNativeSearch = computed<boolean>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return false
    }

    const { model, provider } = getModel(current.modelId)

    return !!model && hasNativeResearchSearch(model, provider?.id)
  })

  /** Its searches run inside the answers, so nothing can stop them. */
  const isNativeSearchHosted = computed<boolean>(() => {
    const { modelId } = selection.value

    return hasNativeSearch.value
      && isHostedResearchSearch('native', getModel(modelId).provider?.id)
  })

  const hasSearch = computed<boolean>(() => {
    return hasNativeSearch.value
      || RESEARCH_KEY_SEARCH_PROVIDERS.some(hasKeyForProvider)
  })

  /** Why the switch is shown but cannot be turned on. */
  const blockedReason = computed<string>(() => {
    if (holdsGoogleData.value) {
      return 'Not available in a chat with Google data'
    }

    return hasSearch.value
      ? ''
      : 'This model needs an Exa or Brave Search key'
  })

  const isOn = computed<boolean>(() => {
    return isRequested.value && isOffered.value && !blockedReason.value
  })

  const modelRequest = computed<CustomResearchModelRequest>(() => {
    const current = selection.value

    return current.source === 'gateway'
      ? { model: current.modelId, gateway: current.gatewayId }
      : { model: current.modelId }
  })

  /** The model can only turn its reasoning on and off. */
  const isReasoningToggle = computed<boolean>(() => {
    const { modelId, source } = selection.value

    return source !== 'gateway'
      && getModel(modelId).model?.reasoning?.mode === 'toggle'
  })

  /** The level that a run would use, `null` when the model has no choice. */
  function resolveReasoning(
    requested: ReasoningLevel | null | undefined,
  ): ReasoningLevel | null {
    const current = selection.value

    if (current.source === 'gateway') {
      return resolveResearchReasoning(requested, {
        gatewayId: current.gatewayId,
        supportsReasoning: gatewayModel.value?.supportsReasoning,
      }, offTools.value)
    }

    const { model, provider } = getModel(current.modelId)

    return resolveResearchReasoning(requested, {
      providerId: provider?.id,
      model,
    }, offTools.value)
  }

  function set(value: boolean) {
    isRequested.value = value
  }

  function clear() {
    isRequested.value = false
  }

  return {
    isOffered,
    hasNativeSearch,
    isNativeSearchHosted,
    hasSearch,
    blockedReason,
    isOn,
    modelRequest,
    isReasoningToggle,
    resolveReasoning,
    set,
    clear,
  }
}
