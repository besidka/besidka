import type { FilePolicyResponse } from '#shared/types/files.d'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import {
  canTransformImages,
  hasImageTransformsInPlan,
} from '#shared/utils/image-upload-format'

/**
 * How uploaded images are saved: format, maximum width and quality, kept in
 * user settings and applied by the server to every upload. The settings
 * show only for users with image transforms in their plan; `canTransform`
 * tells whether slots are left right now (in the plan and in the shared
 * monthly pool). Changes are saved at once, like any other setting.
 */
export function useImageUploadFormat() {
  const filePolicy = useState<FilePolicyResponse | null>(
    'image-uploads:policy',
    () => null,
  )
  const isPolicyLoading = useState<boolean>(
    'image-uploads:policy-loading',
    () => false,
  )
  const {
    imageUploadPreferences: preferences,
    isSettingsLoaded,
    setImageUploadPreferences,
  } = useUserSetting()

  const isAvailable = computed<boolean>(() => {
    if (!filePolicy.value || !isSettingsLoaded.value) {
      return false
    }

    return hasImageTransformsInPlan(filePolicy.value.policy)
  })

  const canTransform = computed<boolean>(() => {
    if (!filePolicy.value) {
      return false
    }

    return canTransformImages(
      filePolicy.value.policy,
      filePolicy.value.globalTransformRemainingMonth,
    )
  })

  async function loadPolicy() {
    if (isPolicyLoading.value) {
      return
    }

    isPolicyLoading.value = true

    try {
      filePolicy.value = await $fetch('/api/v1/files/policy')
    } catch {
      filePolicy.value = null
    } finally {
      isPolicyLoading.value = false
    }
  }

  function savePreferences(
    next: Partial<ImageUploadPreferences>,
  ): Promise<boolean> {
    return setImageUploadPreferences(next)
  }

  return {
    isAvailable,
    canTransform,
    isPolicyLoading,
    preferences,
    isSettingsLoaded,
    loadPolicy,
    savePreferences,
  }
}
