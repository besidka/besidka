import {
  VOICE_INPUT_PROVIDER_IDS,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import type { VoiceInputProviderId } from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'

/**
 * Which voice providers the user can dictate with. Unlike `hasKeyForProvider`
 * this fails closed: until the key summary loads no provider counts, so the
 * mic, the Voice chip and the model rows never appear on a guess. "Automatic"
 * is a real choice only with two or more keys; with one key the picker shows
 * that provider's model as selected. See `docs/chats/voice-input.md`.
 */
export function useVoiceInputKeys() {
  const { hasKeyForProvider, savedKeyProviderIds } = useUserKeys()
  const { voiceInput } = useUserSetting()

  const keyedProviders = computed<VoiceInputProviderId[]>(() => {
    if (!savedKeyProviderIds.value) {
      return []
    }

    return VOICE_INPUT_PROVIDER_IDS.filter((providerId) => {
      return hasKeyForProvider(providerId)
    })
  })

  const isKeysLoaded = computed<boolean>(() => {
    return savedKeyProviderIds.value !== null
  })

  const hasVoiceKey = computed<boolean>(() => {
    return keyedProviders.value.length > 0
  })

  const canChooseAutomatic = computed<boolean>(() => {
    return keyedProviders.value.length > 1
  })

  function isProviderKeyed(providerId: string): boolean {
    return keyedProviders.value.some((keyed) => {
      return keyed === providerId
    })
  }

  const selectedModelId = computed<string | null>(() => {
    if (!hasVoiceKey.value) {
      return null
    }

    if (canChooseAutomatic.value && !voiceInput.value.model) {
      return null
    }

    const resolved = resolveVoiceInputModel(
      getProviders().providers,
      voiceInput.value.model,
      isProviderKeyed,
    )

    return resolved?.model.id ?? null
  })

  return {
    isKeysLoaded,
    keyedProviders,
    hasVoiceKey,
    canChooseAutomatic,
    isProviderKeyed,
    selectedModelId,
  }
}
