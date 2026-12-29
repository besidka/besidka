import type {
  ReasoningCapability,
  ReasoningControlState,
  ReasoningEnabledLevel,
} from '#shared/types/reasoning.d'
import {
  isGatewayReasoningSupported,
  isGatewayToolAllowed,
} from '#shared/utils/gateway-capabilities'
import { providerMeta } from '#shared/utils/provider-meta'
import type { WebSearchOption } from '~/types/web-search'
import { resolveTransferConsentProviderId } from '#shared/utils/legal-consent'
import {
  hasEffortBelowHigh,
  limitReasoningCapability,
} from '#shared/utils/tool-switches'

const noToolCallReason = 'This model does not support tool calling, so it '
  + 'cannot use an external search provider.'

const freeModelSearchReason = 'The built-in search does not work with this '
  + 'free model.'

const askForSearchKeyReason = 'Ask an owner or admin of the organization to '
  + 'add a key for this search.'

export function useChatInput() {
  const { selection, userModel } = useUserModel()
  const { isModelAllowed } = useSpacePolicy()
  const { offTools, isOffWithFreeModel } = useFreeModelTools()
  const { hasKeyForProvider } = useUserKeys()
  const { isFreeChatModel } = useFreeAccess()
  const { getKeysPath } = useKeyAccess()
  const {
    isImageInputSupported,
    canAttachMediaType,
    fileDeliveryContext,
  } = useFileInputSupport()
  const { gatewayModel } = useSelectedModelInfo()
  const gatewayCatalogCache = useGatewayCatalogCache()

  /**
   * Eagerly warms the gateway catalog cache the moment a gateway model is
   * selected — including a gateway selection restored from
   * `usePreferenceStorage()` on a plain page reload, resolved synchronously
   * before this watcher's first run. Without this, `gatewayModel` below
   * stays `null` (and every capability computed fails closed) until the
   * model picker for that specific gateway happens to be opened, which is
   * exactly the bug this closes: the web-search toggle must reflect the
   * model's real capability on load, not only after the picker has fetched
   * its catalog.
   */
  watch(
    () => {
      const current = selection.value

      return current.source === 'gateway' ? current.gatewayId : null
    },
    (gatewayId) => {
      if (!gatewayId) {
        return
      }

      hydrateGatewayCatalog(gatewayId)
    },
    { immediate: true },
  )

  /**
   * True once the current selection's capability state is knowable — always
   * for a direct provider (resolved synchronously from the curated catalog),
   * and for a gateway selection only once `useGatewayCatalogCache()` holds an
   * entry for that `gatewayId`: the catalog was fetched, whether by this
   * composable's `hydrateGatewayCatalog()` watcher above or by the picker's
   * own `useGatewayCatalog()`. `false` while that fetch is still in flight,
   * or forever after a failed fetch that was never retried — either way, the
   * capability computeds below (`reasoningCapability`, `isWebSearchSupported`,
   * ...) are failing closed rather than reporting a real answer, so callers
   * must not treat their current value as ground truth yet. `ChatInput.
   * client.vue`'s reasoning/tools reset watchers key off this to avoid
   * wiping real user state (a persisted reasoning level, a chat's carried-
   * over search tool) during that window instead of only once the model's
   * real capability is known.
   */
  const isModelCapabilityResolved = computed<boolean>(() => {
    const current = selection.value

    if (current.source === 'provider') {
      return true
    }

    return !!gatewayCatalogCache.value[current.gatewayId]
  })

  const selectedModel = computed(() => {
    const currentModel = toValue(userModel)

    if (!currentModel) return null

    const { model } = getModel(currentModel)

    return model
  })

  const selectedModelId = computed<string>(() => {
    return selection.value.modelId
  })

  /**
   * The party that bills the model's own web search: the gateway id for a
   * gateway selection, otherwise the curated provider of the model. Not
   * `selectedTransferProviderId`, which names the underlying vendor for
   * consent and would attach a vendor's list price to a gateway send.
   */
  const selectedModelBillingProviderId = computed<string | null>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return current.gatewayId
    }

    return getModel(current.modelId).provider?.id ?? null
  })

  const researchConfig = computed(() => {
    return getModelResearch(selectedModel.value)
  })

  const isDeepResearchModel = computed<boolean>(() => {
    return !!researchConfig.value
  })

  /**
   * Gateway models resolve web search through the shared catalog signal
   * (`GatewayModel.supportsWebSearch`, `'native' | 'universal' | undefined`)
   * instead of a curated `tools` array — any resolved value means the send
   * gate (`isGatewayToolAllowed` in `#shared/utils/gateway-capabilities`)
   * will accept the request. Reads from the already-cached catalog only, so
   * a persisted gateway selection resolves to `false` for one brief window
   * on load — until the `hydrateGatewayCatalog()` watcher above resolves —
   * the same fail-closed shape the gateway image-input check avoids by
   * failing open, but web search has no safe "assume yes" default the way
   * vision does.
   */
  const isWebSearchSupported = computed<boolean>(() => {
    if (offTools.value.has('web-search') || isOffWithFreeModel('web-search')) {
      return false
    }

    if (selection.value.source === 'gateway') {
      return gatewayModel.value?.supportsWebSearch !== undefined
    }

    return !!selectedModel.value?.tools.includes('web_search')
  })

  /**
   * The gateway counterpart of `Model.toolCall`, mirroring the server-side
   * gate in `index.post.ts` (`gatewayToolCall !== true`): a persisted
   * gateway selection resolves to `false` until `GatewayModel.toolCall` is
   * confirmed `true` from the catalog — eagerly hydrated by the watcher
   * above rather than only on a picker open — so Brave/Exa never appear as
   * offerable ahead of a send the server would then reject.
   */
  const isToolCallingSupported = computed<boolean>(() => {
    if (selection.value.source === 'gateway') {
      return gatewayModel.value?.toolCall === true
    }

    return selectedModel.value?.toolCall === true
  })

  /** Empty when the organization turned web search off. */
  const webSearchProviderOptions = computed<WebSearchOption[]>(() => {
    if (offTools.value.has('web-search')) {
      return []
    }

    const options: WebSearchOption[] = [
      {
        value: 'web_search',
        label: 'Model\'s built-in search',
        enabled: isWebSearchSupported.value,
        disabledReason: isWebSearchSupported.value
          ? undefined
          : isOffWithFreeModel('web-search')
            ? freeModelSearchReason
            : 'This model has no built-in web search.',
      },
    ]

    if (!isToolCallingSupported.value) {
      options.push(
        {
          value: 'web_search_brave',
          label: 'Brave Search',
          providerId: 'brave',
          enabled: false,
          disabledReason: noToolCallReason,
        },
        {
          value: 'web_search_exa',
          label: 'Exa',
          providerId: 'exa',
          enabled: false,
          disabledReason: noToolCallReason,
        },
      )

      return options
    }

    const hasBraveKey = hasKeyForProvider('brave')
    const hasExaKey = hasKeyForProvider('exa')
    const keysPath = getKeysPath({ tab: 'search' })

    if (!keysPath) {
      options.push(
        {
          value: 'web_search_brave',
          label: 'Brave Search',
          providerId: 'brave',
          enabled: hasBraveKey,
          disabledReason: hasBraveKey ? undefined : askForSearchKeyReason,
        },
        {
          value: 'web_search_exa',
          label: 'Exa',
          providerId: 'exa',
          enabled: hasExaKey,
          disabledReason: hasExaKey ? undefined : askForSearchKeyReason,
        },
      )

      return options
    }

    options.push(
      {
        value: 'web_search_brave',
        label: hasBraveKey ? 'Brave Search' : 'Add Brave Search key',
        providerId: 'brave',
        enabled: hasBraveKey,
        addKeyHref: hasBraveKey ? undefined : keysPath,
      },
      {
        value: 'web_search_exa',
        label: hasExaKey ? 'Exa' : 'Add Exa key',
        providerId: 'exa',
        enabled: hasExaKey,
        addKeyHref: hasExaKey ? undefined : keysPath,
      },
    )

    return options
  })

  /**
   * Gateway models resolve image generation from the shared catalog signal
   * (`GatewayModel.supportsImageGeneration`, derived from the model's own
   * OUTPUT modalities — see `shared/utils/gateway-capabilities.ts`) gated
   * through `isGatewayToolAllowed`, the same server-side send-gate policy —
   * a model's catalog entry can report `supportsImageGeneration: true` on a
   * gateway whose policy still rejects the tool (Cloudflare's `@cf/` catalog
   * derives the same output-modalities signal but has no working image
   * generation mechanism), and the toggle must never appear for a send the
   * server would then 400.
   */
  const isImageGenerationSupported = computed<boolean>(() => {
    const current = selection.value

    if (
      offTools.value.has('image-generation')
      || isOffWithFreeModel('image-generation')
    ) {
      return false
    }

    if (current.source === 'gateway') {
      return gatewayModel.value?.supportsImageGeneration === true
        && isGatewayToolAllowed(current.gatewayId, 'image_generation')
    }

    return !!(
      selectedModel.value?.tools.includes('image_generation')
      || isImageGenerationModel(selectedModel.value)
    )
  })

  /**
   * Provider-native code execution is a direct-provider capability only: the
   * curated model lists it in `tools`, and no gateway model ever does.
   */
  const isCodeExecutionSupported = computed<boolean>(() => {
    if (
      selection.value.source === 'gateway'
      || isOffWithFreeModel('code-execution')
    ) {
      return false
    }

    return !!selectedModel.value?.tools.includes('code_execution')
  })

  /**
   * A dedicated image-generation gateway model has no curated
   * `Model.imageGeneration` entry to read (the curated catalog only covers
   * direct providers, and a gateway model id like
   * `google/gemini-3.1-flash-image` never matches a bare curated id like
   * `gemini-3.1-flash-image`), so this mirrors the direct-provider
   * required/forced decision with `isImageGenerationSupported` instead: a
   * live fetch of both Vercel's and OpenRouter's full catalogs confirmed
   * every model reporting an `image` output modality is tagged
   * `image-generation`-only (Flux, Recraft, GPT Image, the Gemini
   * `*-image` line, …) — no general chat model leaks through — so
   * "this gateway model can produce images" and "this gateway model is a
   * dedicated image generator" are the same fact on both catalogs today.
   */
  const isImageGenerationRequired = computed<boolean>(() => {
    if (selection.value.source === 'gateway') {
      return isImageGenerationSupported.value
    }

    return isImageGenerationModel(selectedModel.value)
  })

  /**
   * Gateway models resolve reasoning the same fail-closed way web search
   * does (`isWebSearchSupported` above): a functional control only appears
   * once `isGatewayReasoningSupported` (OpenRouter/Vercel; never Cloudflare
   * — see `#shared/utils/gateway-capabilities`) AND the already-cached
   * catalog reports `supportsReasoning === true` for the selected model. A
   * gateway model carries no curated `low`/`medium`/`high` level list the
   * way direct providers do, so any supported gateway model gets the app's
   * full level set — the server-side mapping per gateway/provider is what
   * actually decides how each level is honored (see
   * `docs/providers/gateways.md`'s "Gateway reasoning" section).
   */
  const gatewayReasoningCapability = computed<
    ReasoningCapability | null
  >(() => {
    const current = selection.value

    if (current.source !== 'gateway') {
      return null
    }

    if (!isGatewayReasoningSupported(current.gatewayId)) {
      return null
    }

    if (gatewayModel.value?.supportsReasoning !== true) {
      return null
    }

    if (
      offTools.value.has('high-reasoning')
      && !hasEffortBelowHigh(gatewayModel.value.reasoning)
    ) {
      return null
    }

    return {
      mode: 'levels',
      levels: reasoningEnabledLevels,
    }
  })

  const reasoningCapability = computed<ReasoningCapability | null>(() => {
    return limitReasoningCapability(
      selection.value.source === 'gateway'
        ? gatewayReasoningCapability.value
        : getReasoningCapability(selectedModel.value),
      offTools.value,
    )
  })

  const isReasoningSupported = computed<boolean>(() => {
    return !!reasoningCapability.value
  })

  /**
   * Read through the same shared helpers as the model picker's brain badge,
   * so a model that shows the badge always gets a reasoning control: a
   * selectable one when `configurable`, a forced-on disabled one when
   * `always-on`.
   */
  const reasoningControlState = computed<ReasoningControlState>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return getGatewayReasoningControlState(
        current.gatewayId,
        gatewayModel.value?.supportsReasoning,
      )
    }

    return getReasoningControlState(selectedModel.value)
  })

  const isReasoningAlwaysOn = computed<boolean>(() => {
    return reasoningControlState.value === 'always-on'
  })

  const reasoningMode = computed<'none' | 'toggle' | 'levels'>(() => {
    if (!reasoningCapability.value) {
      return 'none'
    }

    return reasoningCapability.value.mode
  })

  const canDisableReasoningLevel = computed<boolean>(() => {
    return canDisableReasoning(reasoningCapability.value)
  })

  const reasoningMenuLevels = computed<ReasoningEnabledLevel[]>(() => {
    return getReasoningMenuLevels(reasoningCapability.value)
  })

  /**
   * The `providerMeta` id whose key unlocks the current selection — a gateway
   * id in gateway mode, the owning provider id otherwise. `useUserKeys` maps
   * it to the `keys.provider` enum value, so no caller builds that string.
   */
  const selectedModelKeyOwnerId = computed<string | null>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return current.gatewayId
    }

    return getModel(current.modelId).provider?.id ?? null
  })

  /**
   * The provider whose Art. 49 transfer consent a send with the current
   * selection needs, if any: DeepSeek, Moonshot AI or Qwen directly, or one
   * of their models through a gateway.
   */
  const selectedTransferProviderId = computed<string | null>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      return resolveTransferConsentProviderId({
        gatewayId: current.gatewayId,
        modelId: current.modelId,
      })
    }

    return resolveTransferConsentProviderId({
      providerId: getModel(current.modelId).provider?.id,
    })
  })

  const selectedModelKeyOwnerLabel = computed<string>(() => {
    const ownerId = selectedModelKeyOwnerId.value

    if (!ownerId) {
      return 'this provider'
    }

    return providerMeta[ownerId]?.label ?? ownerId
  })

  const isSelectedModelKeyless = computed<boolean>(() => {
    const ownerId = selectedModelKeyOwnerId.value

    if (!ownerId) {
      return false
    }

    return !hasKeyForProvider(ownerId) && !isFreeChatModel(selection.value)
  })

  /** The organization does not offer it, and there is no stand-in for it. */
  const isSelectedModelOff = computed<boolean>(() => {
    return !isModelAllowed(selection.value)
  })

  /**
   * A gateway selection whose catalog has loaded (`isModelCapabilityResolved`)
   * but no longer lists the persisted `modelId` — removed upstream, or a
   * stale `localStorage` value. Unlike a curated-provider selection (see
   * `useUserModel()`'s own fallback model), a gateway catalog miss is never
   * silently substituted: the user picked that exact model, so
   * `ChatInput.client.vue` surfaces this and blocks send instead.
   */
  const isSelectedModelUnavailable = computed<boolean>(() => {
    const current = selection.value

    if (isSelectedModelOff.value) {
      return true
    }

    if (current.source !== 'gateway') {
      return false
    }

    return isModelCapabilityResolved.value && !gatewayModel.value
  })

  return {
    isWebSearchSupported,
    isToolCallingSupported,
    webSearchProviderOptions,
    isImageGenerationSupported,
    isImageGenerationRequired,
    isCodeExecutionSupported,
    isImageInputSupported,
    canAttachMediaType,
    fileDeliveryContext,
    reasoningCapability,
    reasoningMode,
    reasoningMenuLevels,
    canDisableReasoningLevel,
    isReasoningSupported,
    reasoningControlState,
    isReasoningAlwaysOn,
    researchConfig,
    isDeepResearchModel,
    isSelectedModelKeyless,
    selectedTransferProviderId,
    selectedModelKeyOwnerLabel,
    isModelCapabilityResolved,
    isSelectedModelOff,
    isSelectedModelUnavailable,
    selectedModelId,
    selectedModelBillingProviderId,
  }
}
