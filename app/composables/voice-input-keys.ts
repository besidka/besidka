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
 * chip and the model rows never appear on a guess. With nothing saved it is
 * the default of the site, or the model of the only direct key; otherwise the
 * user picks a model (BES-629: no "Automatic"). See
 * `docs/chats/voice-input.md`.
 */
export function useVoiceInputKeys() {
  const { savedKeyProviderIds } = useUserKeys()
  const { voiceInput } = useUserSetting()
  const { defaultModels } = useDefaultModels()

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
      defaultModels.value.dictation,
    )
  })

  /** The row the picker marks as chosen: `null` while no model can be used. */
  const selectedModelId = computed<string | null>(() => {
    return resolvedEntry.value?.id ?? null
  })

  return {
    isKeysLoaded,
    keyedRoutes,
    keyedProviders,
    hasVoiceKey,
    hasDirectVoiceKey,
    isRouteKeyed,
    resolvedEntry,
    selectedModelId,
  }
}
