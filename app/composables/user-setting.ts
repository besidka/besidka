import type {
  GatewayId,
  GatewayFavoriteModels,
} from '#shared/types/gateways.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { parseReasoningLevel } from '#shared/utils/reasoning'
import type {
  ImageUploadFormat,
  ImageUploadMaxWidth,
  ImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import {
  DEFAULT_IMAGE_UPLOAD_FORMAT,
  DEFAULT_IMAGE_UPLOAD_PREFERENCES,
  parseImageUploadFormat,
  parseImageUploadMaxWidth,
  parseImageUploadQuality,
} from '#shared/utils/image-upload-format'
import { parseError } from 'evlog'
import type {
  BackgroundCostLimitUsd,
  BackgroundTaskSettings,
} from '#shared/types/background-tasks.d'
import type { ResearchSettings } from '#shared/types/research-custom.d'
import type { VoiceInputSettings } from '#shared/types/voice-input.d'
import { resolveBackgroundTaskSettings } from '#shared/utils/background-tasks'
import { resolveResearchSettings } from '#shared/utils/research-custom'
import type {
  VoiceChatSettings,
  VoiceChatSettingsPatch,
} from '#shared/types/voice-chat.d'
import type {
  ReadAloudSettings,
  ReadAloudSettingsPatch,
} from '#shared/types/read-aloud.d'
import {
  mergeReadAloudSettings,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import {
  mergeVoiceChatSettings,
  resolveVoiceChatSettings,
} from '#shared/utils/voice-chat'
import {
  VOICE_INPUT_FAVORITE_PREFIX,
  resolveVoiceInputSettings,
} from '#shared/utils/voice-input'

function toGatewayFavoriteModels(parsed: unknown): GatewayFavoriteModels {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {}
  }

  const favorites: GatewayFavoriteModels = {}

  for (const [gatewayId, modelIds] of Object.entries(parsed)) {
    if (!Array.isArray(modelIds)) {
      continue
    }

    favorites[gatewayId as GatewayId] = modelIds.filter((modelId) => {
      return typeof modelId === 'string'
    })
  }

  return favorites
}

export function useUserSetting() {
  const activeUserId = useState<string | null>(
    'user-settings:active-user-id',
    () => null,
  )
  const loadedUserId = useState<string | null>(
    'user-settings:loaded-user-id',
    () => null,
  )
  const serverStepsExpanded = useState<boolean | null>(
    'user-settings:steps-expanded',
    () => null,
  )
  const serverStepsAutoHide = useState<boolean | null>(
    'user-settings:steps-auto-hide',
    () => null,
  )
  const serverDefaultReasoningLevel = useState<ReasoningLevel | null>(
    'user-settings:default-reasoning-level',
    () => null,
  )
  const serverImageUploadFormat = useState<ImageUploadFormat | null>(
    'user-settings:image-upload-format',
    () => null,
  )
  const serverImageUploadMaxWidth = useState<ImageUploadMaxWidth | null>(
    'user-settings:image-upload-max-width',
    () => null,
  )
  const serverImageUploadQuality = useState<number | null>(
    'user-settings:image-upload-quality',
    () => null,
  )
  const serverAllowExternalLinks = useState<boolean | null>(
    'user-settings:allow-external-links',
    () => null,
  )
  const serverNotificationPromptState = useState<boolean | null>(
    'user-settings:notification-prompt-state',
    () => null,
  )
  const serverSidebarPinned = useState<boolean | null>(
    'user-settings:sidebar-pinned',
    () => null,
  )
  const serverFavoriteModels = useState<string[] | null>(
    'user-settings:favorite-models',
    () => null,
  )
  const serverFavoriteGatewayModels = useState<GatewayFavoriteModels | null>(
    'user-settings:favorite-gateway-models',
    () => null,
  )
  const serverDismissedLegalNoticeIds = useState<string[] | null>(
    'user-settings:dismissed-legal-notice-ids',
    () => null,
  )
  const serverDismissedOfferIds = useState<number[] | null>(
    'user-settings:dismissed-offer-ids',
    () => null,
  )
  const serverVoiceInput = useState<VoiceInputSettings | null>(
    'user-settings:voice-input',
    () => null,
  )
  const serverResearch = useState<ResearchSettings | null>(
    'user-settings:research',
    () => null,
  )
  const serverBackgroundTasks = useState<BackgroundTaskSettings | null>(
    'user-settings:background-tasks',
    () => null,
  )
  const serverVoiceChat = useState<VoiceChatSettings | null>(
    'user-settings:voice-chat',
    () => null,
  )
  const serverReadAloud = useState<ReadAloudSettings | null>(
    'user-settings:read-aloud',
    () => null,
  )
  const isLoadingSettings = useState<boolean>(
    'user-settings:is-loading',
    () => false,
  )
  const isSavingSettings = useState<boolean>(
    'user-settings:is-saving',
    () => false,
  )
  const settingsError = useState<string | null>(
    'user-settings:error',
    () => null,
  )
  const lastSyncToken = useState<number>(
    'user-settings:sync-token',
    () => 0,
  )
  const lastDefaultReasoningLevelRequestToken = useState<number>(
    'user-settings:default-reasoning-level-request-token',
    () => 0,
  )
  const lastImageUploadFormatRequestToken = useState<number>(
    'user-settings:image-upload-format-request-token',
    () => 0,
  )
  const lastFavoriteModelsRequestToken = useState<number>(
    'user-settings:favorite-models-request-token',
    () => 0,
  )
  const lastFavoriteGatewayModelsRequestToken = useState<number>(
    'user-settings:favorite-gateway-models-request-token',
    () => 0,
  )
  const prefStorage = usePreferenceStorage()
  const fallbackStepsExpanded = customRef<boolean>((track, trigger) => ({
    get() {
      track()

      const raw = prefStorage.getItem('settings_reasoning_expanded')

      return raw !== null ? raw === 'true' : false
    },
    set(value) {
      prefStorage.setItem('settings_reasoning_expanded', String(value))
      trigger()
    },
  }))
  const fallbackStepsAutoHide = customRef<boolean>((track, trigger) => ({
    get() {
      track()

      const raw = prefStorage.getItem('settings_reasoning_auto_hide')

      return raw !== null ? raw === 'true' : true
    },
    set(value) {
      prefStorage.setItem('settings_reasoning_auto_hide', String(value))
      trigger()
    },
  }))
  const fallbackSidebarPinned = customRef<boolean>((track, trigger) => ({
    get() {
      track()

      const raw = prefStorage.getItem('settings_sidebar_pinned')

      return raw !== null ? raw === 'true' : false
    },
    set(value) {
      prefStorage.setItem('settings_sidebar_pinned', String(value))
      trigger()
    },
  }))
  const fallbackFavoriteModels = customRef<string[]>((track, trigger) => ({
    get() {
      track()

      const raw = prefStorage.getItem('settings_favorite_models')

      if (raw === null) {
        return []
      }

      try {
        const parsed = JSON.parse(raw)

        return Array.isArray(parsed) ? parsed as string[] : []
      } catch {
        return []
      }
    },
    set(value) {
      prefStorage.setItem('settings_favorite_models', JSON.stringify(value))
      trigger()
    },
  }))
  const fallbackFavoriteGatewayModels = customRef<GatewayFavoriteModels>(
    (track, trigger) => ({
      get() {
        track()

        const raw = prefStorage.getItem('settings_favorite_gateway_models')

        if (raw === null) {
          return {}
        }

        try {
          return toGatewayFavoriteModels(JSON.parse(raw))
        } catch {
          return {}
        }
      },
      set(value) {
        prefStorage.setItem(
          'settings_favorite_gateway_models',
          JSON.stringify(value),
        )
        trigger()
      },
    }),
  )

  const stepsExpanded = computed<boolean>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
      || serverStepsExpanded.value === null
    ) {
      return fallbackStepsExpanded.value
    }

    return serverStepsExpanded.value
  })

  const stepsAutoHide = computed<boolean>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
      || serverStepsAutoHide.value === null
    ) {
      return fallbackStepsAutoHide.value
    }

    return serverStepsAutoHide.value
  })

  const isSettingsLoaded = computed<boolean>(() => {
    return Boolean(activeUserId.value)
      && loadedUserId.value === activeUserId.value
  })

  const dismissedLegalNoticeIds = computed<string[]>(() => {
    if (!isSettingsLoaded.value) {
      return []
    }

    return serverDismissedLegalNoticeIds.value ?? []
  })

  const dismissedOfferIds = computed<number[]>(() => {
    return isSettingsLoaded.value ? serverDismissedOfferIds.value ?? [] : []
  })

  const defaultReasoningLevel = computed<ReasoningLevel | null>(() => {
    if (!isSettingsLoaded.value) {
      return null
    }

    return serverDefaultReasoningLevel.value
  })

  const imageUploadFormat = computed<ImageUploadFormat>(() => {
    if (!isSettingsLoaded.value) {
      return DEFAULT_IMAGE_UPLOAD_FORMAT
    }

    return serverImageUploadFormat.value ?? DEFAULT_IMAGE_UPLOAD_FORMAT
  })

  const imageUploadPreferences = computed<ImageUploadPreferences>(() => {
    if (!isSettingsLoaded.value) {
      return DEFAULT_IMAGE_UPLOAD_PREFERENCES
    }

    return {
      format: imageUploadFormat.value,
      maxWidth: serverImageUploadMaxWidth.value
        ?? DEFAULT_IMAGE_UPLOAD_PREFERENCES.maxWidth,
      quality: serverImageUploadQuality.value
        ?? DEFAULT_IMAGE_UPLOAD_PREFERENCES.quality,
    }
  })

  const voiceChat = computed<VoiceChatSettings>(() => {
    return resolveVoiceChatSettings(serverVoiceChat.value)
  })

  const readAloud = computed<ReadAloudSettings>(() => {
    return resolveReadAloudSettings(serverReadAloud.value)
  })

  const voiceInput = computed<VoiceInputSettings>(() => {
    return resolveVoiceInputSettings(serverVoiceInput.value)
  })

  const research = computed<ResearchSettings>(() => {
    return resolveResearchSettings(serverResearch.value)
  })

  const backgroundTasks = computed<BackgroundTaskSettings>(() => {
    return resolveBackgroundTaskSettings(serverBackgroundTasks.value)
  })

  const allowExternalLinks = computed<boolean>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
    ) {
      return false
    }

    return serverAllowExternalLinks.value ?? false
  })

  // Genuine tri-state, unlike allowExternalLinks above: null means "not
  // loaded yet" to callers as much as it means "never asked", so this is
  // not collapsed to a boolean default here — the notification-prompt
  // composable needs to tell "unknown" apart from "explicitly declined".
  const notificationPromptState = computed<boolean | null>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
    ) {
      return null
    }

    return serverNotificationPromptState.value
  })

  const sidebarPinned = computed<boolean>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
      || serverSidebarPinned.value === null
    ) {
      return fallbackSidebarPinned.value
    }

    return serverSidebarPinned.value
  })

  const rawFavoriteModels = computed<string[]>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
      || serverFavoriteModels.value === null
    ) {
      return fallbackFavoriteModels.value
    }

    return serverFavoriteModels.value
  })

  const catalogModelIds = computed<Set<string>>(() => {
    const { providers } = getProviders()

    return new Set(
      providers.flatMap((provider) => {
        return provider.models.map((model) => {
          return model.id
        })
      }),
    )
  })

  // Filtered against the live catalog so a favorited model that was later
  // removed or renamed upstream can't keep a phantom entry visible in the
  // picker UI. `rawFavoriteModels` (unfiltered) remains what gets read for
  // building the next PATCH payload, so a stale id is never silently
  // dropped from what's actually persisted.
  const favoriteModels = computed<string[]>(() => {
    return rawFavoriteModels.value.filter((modelId) => {
      return catalogModelIds.value.has(modelId)
    })
  })

  // Intentionally NOT filtered against a catalog, unlike favoriteModels
  // above: gateway catalogs are fetched at runtime, so any catalog-based
  // filter here would read as "empty" while a fetch is pending and wipe the
  // favorites it then persists. Callers scope these ids by only rendering
  // rows a loaded catalog actually returned.
  const favoriteGatewayModels = computed<GatewayFavoriteModels>(() => {
    if (
      !activeUserId.value
      || loadedUserId.value !== activeUserId.value
      || serverFavoriteGatewayModels.value === null
    ) {
      return fallbackFavoriteGatewayModels.value
    }

    return serverFavoriteGatewayModels.value
  })

  const favoriteVoiceModels = computed<string[]>(() => {
    return rawFavoriteModels.value
      .filter((modelId) => {
        return modelId.startsWith(VOICE_INPUT_FAVORITE_PREFIX)
      })
      .map((modelId) => {
        return modelId.slice(VOICE_INPUT_FAVORITE_PREFIX.length)
      })
  })

  function getFavoriteGatewayModels(gatewayId: GatewayId): string[] {
    return favoriteGatewayModels.value[gatewayId] ?? []
  }

  async function migrateLegacyDefaultReasoningLevel(
    userId: string,
    syncToken: number,
    level: ReasoningLevel,
  ) {
    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          defaultReasoningLevel: level,
        },
      })
    } catch {
      if (
        activeUserId.value === userId
        && lastSyncToken.value === syncToken
      ) {
        serverDefaultReasoningLevel.value = null
      }

      return
    }

    prefStorage.removeItem('settings_reasoning_level')
  }

  async function syncForUser(userId: string) {
    activeUserId.value = userId
    settingsError.value = null

    if (
      loadedUserId.value === userId
      && serverStepsExpanded.value !== null
    ) {
      return
    }

    if (isLoadingSettings.value && activeUserId.value === userId) {
      return
    }

    const syncToken = lastSyncToken.value + 1
    lastSyncToken.value = syncToken
    isLoadingSettings.value = true

    try {
      const response = await $fetch('/api/v1/profiles/settings')

      if (
        activeUserId.value !== userId
        || lastSyncToken.value !== syncToken
      ) {
        return
      }

      const nextStepsExpanded = Boolean(
        response.reasoningExpanded,
      )
      const nextStepsAutoHide = Boolean(
        response.reasoningAutoHide ?? true,
      )

      loadedUserId.value = userId
      serverStepsExpanded.value = nextStepsExpanded
      fallbackStepsExpanded.value = nextStepsExpanded
      serverStepsAutoHide.value = nextStepsAutoHide
      fallbackStepsAutoHide.value = nextStepsAutoHide
      const savedDefaultReasoningLevel = parseReasoningLevel(
        response.defaultReasoningLevel,
      )
      const legacyDefaultReasoningLevel = savedDefaultReasoningLevel === null
        ? parseReasoningLevel(prefStorage.getItem('settings_reasoning_level'))
        : null

      serverDefaultReasoningLevel.value = savedDefaultReasoningLevel
        ?? legacyDefaultReasoningLevel
      serverImageUploadFormat.value = parseImageUploadFormat(
        response.imageUploadFormat,
      )
      serverImageUploadMaxWidth.value = parseImageUploadMaxWidth(
        response.imageUploadMaxWidth,
      )
      serverImageUploadQuality.value = parseImageUploadQuality(
        response.imageUploadQuality,
      )
      serverAllowExternalLinks.value = response.allowExternalLinks ?? null
      serverVoiceInput.value = response.voiceInput
        ? resolveVoiceInputSettings(response.voiceInput)
        : null
      serverResearch.value = resolveResearchSettings(response.research)
      serverBackgroundTasks.value = resolveBackgroundTaskSettings(
        response.backgroundTasks,
      )
      serverVoiceChat.value = response.voiceChat ?? null
      serverReadAloud.value = response.readAloud ?? null
      serverNotificationPromptState.value
        = response.notificationPromptState ?? null

      const nextSidebarPinned = Boolean(response.sidebarPinned)
      serverSidebarPinned.value = nextSidebarPinned
      fallbackSidebarPinned.value = nextSidebarPinned

      const nextFavoriteModels = response.favoriteModels ?? []
      serverFavoriteModels.value = nextFavoriteModels
      fallbackFavoriteModels.value = nextFavoriteModels

      const nextFavoriteGatewayModels = toGatewayFavoriteModels(
        response.favoriteGatewayModels,
      )
      serverFavoriteGatewayModels.value = nextFavoriteGatewayModels
      fallbackFavoriteGatewayModels.value = nextFavoriteGatewayModels
      serverDismissedLegalNoticeIds.value
        = response.dismissedLegalNoticeIds ?? []
      serverDismissedOfferIds.value = response.dismissedOfferIds ?? []

      if (legacyDefaultReasoningLevel !== null) {
        await migrateLegacyDefaultReasoningLevel(
          userId,
          syncToken,
          legacyDefaultReasoningLevel,
        )
      }
    } catch (exception) {
      if (
        activeUserId.value !== userId
        || lastSyncToken.value !== syncToken
      ) {
        return
      }

      loadedUserId.value = null
      serverStepsExpanded.value = null
      serverStepsAutoHide.value = null
      serverDefaultReasoningLevel.value = null
      serverImageUploadFormat.value = null
      serverImageUploadMaxWidth.value = null
      serverImageUploadQuality.value = null
      serverAllowExternalLinks.value = null
      serverVoiceInput.value = null
      serverResearch.value = null
      serverBackgroundTasks.value = null
      serverVoiceChat.value = null
      serverReadAloud.value = null
      serverNotificationPromptState.value = null
      serverSidebarPinned.value = null
      serverFavoriteModels.value = null
      serverFavoriteGatewayModels.value = null
      serverDismissedLegalNoticeIds.value = null
      serverDismissedOfferIds.value = null

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to load profile settings'
    } finally {
      if (lastSyncToken.value === syncToken) {
        isLoadingSettings.value = false
      }
    }
  }

  async function setStepsExpanded(
    stepsExpanded: boolean,
  ) {
    settingsError.value = null

    const previousFallbackStepsExpanded
      = fallbackStepsExpanded.value
    fallbackStepsExpanded.value = stepsExpanded

    if (!activeUserId.value) {
      requestPersistence()

      return
    }

    const currentUserId = activeUserId.value as string
    const previousServerStepsExpanded
      = serverStepsExpanded.value as boolean

    serverStepsExpanded.value = stepsExpanded
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          reasoningExpanded: stepsExpanded,
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      loadedUserId.value = currentUserId
      serverStepsExpanded.value = stepsExpanded
      fallbackStepsExpanded.value = stepsExpanded
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverStepsExpanded.value = previousServerStepsExpanded
      fallbackStepsExpanded.value = previousFallbackStepsExpanded

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      isSavingSettings.value = false
    }
  }

  async function setStepsAutoHide(value: boolean) {
    settingsError.value = null

    const previousFallbackStepsAutoHide
      = fallbackStepsAutoHide.value
    fallbackStepsAutoHide.value = value

    if (!activeUserId.value) {
      requestPersistence()

      return
    }

    const currentUserId = activeUserId.value as string
    const previousServerStepsAutoHide
      = serverStepsAutoHide.value as boolean

    serverStepsAutoHide.value = value
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          reasoningAutoHide: value,
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      loadedUserId.value = currentUserId
      serverStepsAutoHide.value = value
      fallbackStepsAutoHide.value = value
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverStepsAutoHide.value = previousServerStepsAutoHide
      fallbackStepsAutoHide.value = previousFallbackStepsAutoHide

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      isSavingSettings.value = false
    }
  }

  async function setDefaultReasoningLevel(level: ReasoningLevel | null) {
    settingsError.value = null

    if (!activeUserId.value) {
      return
    }

    const currentUserId = activeUserId.value as string
    const previousValue = serverDefaultReasoningLevel.value

    serverDefaultReasoningLevel.value = level
    isSavingSettings.value = true

    const requestToken = lastDefaultReasoningLevelRequestToken.value + 1
    lastDefaultReasoningLevelRequestToken.value = requestToken

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          defaultReasoningLevel: level,
        },
      })

      if (
        activeUserId.value !== currentUserId
        || lastDefaultReasoningLevelRequestToken.value !== requestToken
      ) {
        return
      }

      loadedUserId.value = currentUserId
      serverDefaultReasoningLevel.value = level
    } catch (exception) {
      if (
        activeUserId.value !== currentUserId
        || lastDefaultReasoningLevelRequestToken.value !== requestToken
      ) {
        return
      }

      serverDefaultReasoningLevel.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      useErrorMessage(
        parsedException.message || 'Failed to save default reasoning effort.',
        parsedException.why,
      )
    } finally {
      if (lastDefaultReasoningLevelRequestToken.value === requestToken) {
        isSavingSettings.value = false
      }
    }
  }

  /**
   * Saves how uploaded images are stored while image transforms are on:
   * format, maximum width and quality, any of them in one PATCH.
   * Optimistic, like the default reasoning level: the values show at once
   * and are put back when the save fails. Returns whether they were saved.
   */
  async function setImageUploadPreferences(
    preferences: Partial<ImageUploadPreferences>,
  ): Promise<boolean> {
    settingsError.value = null

    if (!activeUserId.value) {
      return false
    }

    const currentUserId = activeUserId.value as string
    const previousFormat = serverImageUploadFormat.value
    const previousMaxWidth = serverImageUploadMaxWidth.value
    const previousQuality = serverImageUploadQuality.value
    const body: {
      imageUploadFormat?: ImageUploadFormat
      imageUploadMaxWidth?: ImageUploadMaxWidth
      imageUploadQuality?: number
    } = {}

    if (preferences.format !== undefined) {
      body.imageUploadFormat = preferences.format
      serverImageUploadFormat.value = preferences.format
    }

    if (preferences.maxWidth !== undefined) {
      body.imageUploadMaxWidth = preferences.maxWidth
      serverImageUploadMaxWidth.value = preferences.maxWidth
    }

    if (preferences.quality !== undefined) {
      body.imageUploadQuality = preferences.quality
      serverImageUploadQuality.value = preferences.quality
    }

    isSavingSettings.value = true

    const requestToken = lastImageUploadFormatRequestToken.value + 1
    lastImageUploadFormatRequestToken.value = requestToken

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body,
      })

      if (
        activeUserId.value !== currentUserId
        || lastImageUploadFormatRequestToken.value !== requestToken
      ) {
        return false
      }

      loadedUserId.value = currentUserId

      return true
    } catch (exception) {
      if (
        activeUserId.value !== currentUserId
        || lastImageUploadFormatRequestToken.value !== requestToken
      ) {
        return false
      }

      serverImageUploadFormat.value = previousFormat
      serverImageUploadMaxWidth.value = previousMaxWidth
      serverImageUploadQuality.value = previousQuality

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      useErrorMessage(
        parsedException.message || 'Failed to save the image settings.',
        parsedException.why,
      )

      return false
    } finally {
      if (lastImageUploadFormatRequestToken.value === requestToken) {
        isSavingSettings.value = false
      }
    }
  }

  async function setAllowExternalLinks(value: boolean) {
    settingsError.value = null

    if (!activeUserId.value) {
      return
    }

    const currentUserId = activeUserId.value as string
    const previousValue = serverAllowExternalLinks.value

    serverAllowExternalLinks.value = value
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          allowExternalLinks: value,
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      loadedUserId.value = currentUserId
      serverAllowExternalLinks.value = value
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverAllowExternalLinks.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      isSavingSettings.value = false
    }
  }

  /**
   * Saves part of the voice chat settings, for the next call. The change
   * shows at once and is undone when the server refuses it.
   */
  async function setVoiceChat(patch: VoiceChatSettingsPatch) {
    settingsError.value = null

    if (!activeUserId.value) {
      return false
    }

    const currentUserId = activeUserId.value
    const previousValue = serverVoiceChat.value

    serverVoiceChat.value = mergeVoiceChatSettings(voiceChat.value, patch)
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { voiceChat: patch },
      })

      return true
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return false
      }

      serverVoiceChat.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      return false
    } finally {
      isSavingSettings.value = false
    }
  }

  /**
   * Saves part of the read aloud settings, for the next reading. The
   * change shows at once and is undone when the server refuses it.
   */
  async function setReadAloud(patch: ReadAloudSettingsPatch) {
    settingsError.value = null

    if (!activeUserId.value) {
      return false
    }

    const currentUserId = activeUserId.value
    const previousValue = serverReadAloud.value

    serverReadAloud.value = mergeReadAloudSettings(readAloud.value, patch)
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { readAloud: patch },
      })

      return true
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return false
      }

      serverReadAloud.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      return false
    } finally {
      isSavingSettings.value = false
    }
  }

  /**
   * Saves part of the voice input settings. The change shows at once and
   * is undone when the server refuses it.
   */
  async function setVoiceInput(patch: Partial<VoiceInputSettings>) {
    settingsError.value = null

    if (!activeUserId.value) {
      return false
    }

    const currentUserId = activeUserId.value as string
    const previousValue = serverVoiceInput.value

    serverVoiceInput.value = resolveVoiceInputSettings({
      ...voiceInput.value,
      ...patch,
      noticeAckProviders: patch.noticeAckProviders
        ? [...new Set([
          ...voiceInput.value.noticeAckProviders,
          ...patch.noticeAckProviders,
        ])]
        : voiceInput.value.noticeAckProviders,
    })
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { voiceInput: patch },
      })

      return true
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return false
      }

      serverVoiceInput.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      return false
    } finally {
      isSavingSettings.value = false
    }
  }

  /**
   * Remembers the sources and the search provider of custom deep research.
   * The choice holds for the open page even when the save fails, because the
   * start of a run sends it anyway.
   */
  async function setResearch(patch: Partial<ResearchSettings>) {
    settingsError.value = null

    const settings: ResearchSettings = { ...research.value, ...patch }

    serverResearch.value = settings

    if (!activeUserId.value) {
      return
    }

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { research: settings },
      })
    } catch (exception) {
      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    }
  }

  /** What one task may spend after the page closes. */
  async function setBackgroundCostLimit(
    costLimitUsd: BackgroundCostLimitUsd,
  ): Promise<boolean> {
    const previousSettings = backgroundTasks.value
    const settings: BackgroundTaskSettings = { costLimitUsd }

    settingsError.value = null
    serverBackgroundTasks.value = settings

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { backgroundTasks: settings },
      })

      return true
    } catch (exception) {
      const parsedException = parseError(exception)

      serverBackgroundTasks.value = previousSettings
      settingsError.value = parsedException.message
        || 'Failed to save profile settings'

      return false
    }
  }

  async function setNotificationPromptState(value: boolean) {
    settingsError.value = null

    if (!activeUserId.value) {
      return
    }

    const currentUserId = activeUserId.value as string
    const previousValue = serverNotificationPromptState.value

    serverNotificationPromptState.value = value
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          notificationPromptState: value,
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      loadedUserId.value = currentUserId
      serverNotificationPromptState.value = value
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverNotificationPromptState.value = previousValue

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      isSavingSettings.value = false
    }
  }

  async function setSidebarPinned(
    sidebarPinned: boolean,
  ) {
    settingsError.value = null

    const previousFallbackSidebarPinned
      = fallbackSidebarPinned.value
    fallbackSidebarPinned.value = sidebarPinned

    if (!activeUserId.value) {
      requestPersistence()

      return
    }

    const currentUserId = activeUserId.value as string
    const previousServerSidebarPinned
      = serverSidebarPinned.value as boolean

    serverSidebarPinned.value = sidebarPinned
    isSavingSettings.value = true

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          sidebarPinned,
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      loadedUserId.value = currentUserId
      serverSidebarPinned.value = sidebarPinned
      fallbackSidebarPinned.value = sidebarPinned
    } catch (exception) {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverSidebarPinned.value = previousServerSidebarPinned
      fallbackSidebarPinned.value = previousFallbackSidebarPinned

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      isSavingSettings.value = false
    }
  }

  async function setFavoriteModels(favoriteModels: string[]) {
    settingsError.value = null

    const previousFallbackFavoriteModels
      = fallbackFavoriteModels.value
    fallbackFavoriteModels.value = favoriteModels

    if (!activeUserId.value) {
      requestPersistence()

      return
    }

    const currentUserId = activeUserId.value as string
    const previousServerFavoriteModels
      = serverFavoriteModels.value as string[]

    serverFavoriteModels.value = favoriteModels
    isSavingSettings.value = true

    const requestToken = lastFavoriteModelsRequestToken.value + 1
    lastFavoriteModelsRequestToken.value = requestToken

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          favoriteModels,
        },
      })

      if (
        activeUserId.value !== currentUserId
        || lastFavoriteModelsRequestToken.value !== requestToken
      ) {
        return
      }

      loadedUserId.value = currentUserId
      serverFavoriteModels.value = favoriteModels
      fallbackFavoriteModels.value = favoriteModels
    } catch (exception) {
      if (
        activeUserId.value !== currentUserId
        || lastFavoriteModelsRequestToken.value !== requestToken
      ) {
        return
      }

      serverFavoriteModels.value = previousServerFavoriteModels
      fallbackFavoriteModels.value = previousFallbackFavoriteModels

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      if (lastFavoriteModelsRequestToken.value === requestToken) {
        isSavingSettings.value = false
      }
    }
  }

  async function toggleFavoriteModel(modelId: string) {
    const current = rawFavoriteModels.value
    const next = current.includes(modelId)
      ? current.filter((id) => {
        return id !== modelId
      })
      : [...current, modelId]

    await setFavoriteModels(next)
  }

  async function setFavoriteGatewayModels(
    favoriteGatewayModels: GatewayFavoriteModels,
  ) {
    settingsError.value = null

    const previousFallbackFavoriteGatewayModels
      = fallbackFavoriteGatewayModels.value
    fallbackFavoriteGatewayModels.value = favoriteGatewayModels

    if (!activeUserId.value) {
      requestPersistence()

      return
    }

    const currentUserId = activeUserId.value as string
    const previousServerFavoriteGatewayModels
      = serverFavoriteGatewayModels.value as GatewayFavoriteModels

    serverFavoriteGatewayModels.value = favoriteGatewayModels
    isSavingSettings.value = true

    const requestToken = lastFavoriteGatewayModelsRequestToken.value + 1
    lastFavoriteGatewayModelsRequestToken.value = requestToken

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          favoriteGatewayModels,
        },
      })

      if (
        activeUserId.value !== currentUserId
        || lastFavoriteGatewayModelsRequestToken.value !== requestToken
      ) {
        return
      }

      loadedUserId.value = currentUserId
      serverFavoriteGatewayModels.value = favoriteGatewayModels
      fallbackFavoriteGatewayModels.value = favoriteGatewayModels
    } catch (exception) {
      if (
        activeUserId.value !== currentUserId
        || lastFavoriteGatewayModelsRequestToken.value !== requestToken
      ) {
        return
      }

      serverFavoriteGatewayModels.value = previousServerFavoriteGatewayModels
      fallbackFavoriteGatewayModels.value
        = previousFallbackFavoriteGatewayModels

      const parsedException = parseError(exception)

      settingsError.value = parsedException.message
        || 'Failed to save profile settings'
    } finally {
      if (lastFavoriteGatewayModelsRequestToken.value === requestToken) {
        isSavingSettings.value = false
      }
    }
  }

  async function toggleFavoriteVoiceModel(entryId: string) {
    await toggleFavoriteModel(`${VOICE_INPUT_FAVORITE_PREFIX}${entryId}`)
  }

  async function toggleFavoriteGatewayModel(
    gatewayId: GatewayId,
    modelId: string,
  ) {
    const current = favoriteGatewayModels.value
    const currentForGateway = current[gatewayId] ?? []
    const nextForGateway = currentForGateway.includes(modelId)
      ? currentForGateway.filter((id) => {
        return id !== modelId
      })
      : [...currentForGateway, modelId]

    await setFavoriteGatewayModels({
      ...current,
      [gatewayId]: nextForGateway,
    })
  }

  async function dismissLegalNotice(noticeId: string) {
    if (!activeUserId.value || !isSettingsLoaded.value) {
      return
    }

    const currentUserId = activeUserId.value as string
    const previousDismissedIds = serverDismissedLegalNoticeIds.value ?? []

    if (previousDismissedIds.includes(noticeId)) {
      return
    }

    serverDismissedLegalNoticeIds.value = [
      ...previousDismissedIds,
      noticeId,
    ]

    try {
      const response = await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: {
          dismissLegalNoticeIds: [noticeId],
        },
      })

      if (activeUserId.value !== currentUserId) {
        return
      }

      serverDismissedLegalNoticeIds.value
        = response.dismissedLegalNoticeIds ?? [noticeId]
    } catch {
      if (activeUserId.value !== currentUserId) {
        return
      }

      serverDismissedLegalNoticeIds.value = previousDismissedIds
    }
  }

  /** The banner stays closed on this page also when the save fails. */
  async function dismissOffer(offerId: number) {
    const currentUserId = activeUserId.value

    if (!currentUserId || dismissedOfferIds.value.includes(offerId)) {
      return
    }

    try {
      const response = await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { dismissOfferIds: [offerId] },
      })

      if (activeUserId.value === currentUserId) {
        serverDismissedOfferIds.value = response.dismissedOfferIds ?? [offerId]
      }
    } catch {
      return
    }
  }

  function clearUserContext() {
    activeUserId.value = null
    loadedUserId.value = null
    serverStepsExpanded.value = null
    serverStepsAutoHide.value = null
    serverDefaultReasoningLevel.value = null
    serverImageUploadFormat.value = null
    serverImageUploadMaxWidth.value = null
    serverImageUploadQuality.value = null
    serverAllowExternalLinks.value = null
    serverVoiceInput.value = null
    serverResearch.value = null
    serverBackgroundTasks.value = null
    serverVoiceChat.value = null
    serverReadAloud.value = null
    serverNotificationPromptState.value = null
    serverSidebarPinned.value = null
    serverFavoriteModels.value = null
    serverFavoriteGatewayModels.value = null
    serverDismissedLegalNoticeIds.value = null
    serverDismissedOfferIds.value = null
    settingsError.value = null
    isLoadingSettings.value = false
    isSavingSettings.value = false
  }

  return {
    activeUserId,
    stepsExpanded,
    stepsAutoHide,
    defaultReasoningLevel,
    imageUploadFormat,
    imageUploadPreferences,
    isSettingsLoaded,
    allowExternalLinks,
    voiceInput,
    research,
    backgroundTasks,
    setBackgroundCostLimit,
    voiceChat,
    readAloud,
    notificationPromptState,
    sidebarPinned,
    favoriteModels,
    favoriteGatewayModels,
    getFavoriteGatewayModels,
    favoriteVoiceModels,
    isLoadingSettings,
    isSavingSettings,
    settingsError,
    syncForUser,
    setStepsExpanded,
    setStepsAutoHide,
    setDefaultReasoningLevel,
    setImageUploadPreferences,
    setAllowExternalLinks,
    setVoiceInput,
    setResearch,
    setVoiceChat,
    setReadAloud,
    setNotificationPromptState,
    setSidebarPinned,
    setFavoriteModels,
    toggleFavoriteModel,
    setFavoriteGatewayModels,
    toggleFavoriteGatewayModel,
    toggleFavoriteVoiceModel,
    dismissedLegalNoticeIds,
    dismissLegalNotice,
    dismissedOfferIds,
    dismissOffer,
    clearUserContext,
  }
}
