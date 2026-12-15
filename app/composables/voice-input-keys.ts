import {
  VOICE_INPUT_ROUTE_IDS,
  getVoiceInputRouteKeyProviderId,
  isVoiceInputDirectProviderId,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import type { VoiceInputRouteId } from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'

/**
 * Which voice routes the user can dictate with: direct providers (OpenAI,
 * Google, xAI, DeepSeek, Qwen) and gateways (Cloudflare AI Gateway,
 * OpenRouter, Vercel AI Gateway). Unlike `hasKeyForProvider` this fails
 * closed: until the key summary loads no route counts, so the mic, the Voice
 * chip and the model rows never appear on a guess. "Automatic" walks direct
 * keys only and is a real choice only with two or more of them; a gateway
 * model is used only when the user picked it. See `docs/chats/voice-input.md`.
 */
export function useVoiceInputKeys() {
  const { savedKeyProviderIds } = useUserKeys()
  const { voiceInput } = useUserSetting()

  const keyedRoutes = computed<VoiceInputRouteId[]>(() => {
    const saved = savedKeyProviderIds.value

    if (!saved) {
      return []
    }

    return VOICE_INPUT_ROUTE_IDS.filter((route) => {
      return saved.includes(getVoiceInputRouteKeyProviderId(route))
    })
  })

  const keyedProviders = computed<VoiceInputRouteId[]>(() => {
    return keyedRoutes.value.filter((route) => {
      return isVoiceInputDirectProviderId(route)
    })
  })

  const isKeysLoaded = computed<boolean>(() => {
    return savedKeyProviderIds.value !== null
  })

  const hasVoiceKey = computed<boolean>(() => {
    return keyedRoutes.value.length > 0
  })

  const hasDirectVoiceKey = computed<boolean>(() => {
    return keyedProviders.value.length > 0
  })

  const canChooseAutomatic = computed<boolean>(() => {
    return keyedProviders.value.length > 1
  })

  function isRouteKeyed(route: string): boolean {
    return keyedRoutes.value.some((keyed) => {
      return keyed === route
    })
  }

  const resolvedEntry = computed(() => {
    if (!hasVoiceKey.value) {
      return null
    }

    return resolveVoiceInputModel(
      getProviders().providers,
      voiceInput.value.model,
      isRouteKeyed,
    )
  })

  /**
   * The row the picker marks as chosen: `null` is "Automatic" while it is a
   * real choice and nothing else is saved.
   */
  const selectedModelId = computed<string | null>(() => {
    if (!hasVoiceKey.value) {
      return null
    }

    if (canChooseAutomatic.value && !voiceInput.value.model) {
      return null
    }

    return resolvedEntry.value?.id ?? null
  })

  return {
    isKeysLoaded,
    keyedRoutes,
    keyedProviders,
    hasVoiceKey,
    hasDirectVoiceKey,
    canChooseAutomatic,
    isRouteKeyed,
    resolvedEntry,
    selectedModelId,
  }
}
