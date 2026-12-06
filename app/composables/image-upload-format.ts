import type { FilePolicyResponse } from '#shared/types/files.d'
import type {
  ConvertedImageUploadFormat,
  ImageUploadMaxWidth,
  ImageUploadPreferences,
} from '#shared/utils/image-upload-format'
import {
  IMAGE_UPLOAD_FORMAT_HEADER,
  IMAGE_UPLOAD_MAX_WIDTH_HEADER,
  IMAGE_UPLOAD_QUALITY_HEADER,
  canTransformImages,
  isSameImageUploadPreferences,
} from '#shared/utils/image-upload-format'

export interface ChatImageUploadPreferences extends ImageUploadPreferences {
  format: ConvertedImageUploadFormat
}

/**
 * How the next uploads from the composer are saved: format, maximum width
 * and quality. The saved default lives in user settings; a choice in the
 * tools menu holds for this browser session only, until it is saved as the
 * default or changed back. The picker shows only while transforms can still
 * run (slots left in the user's plan and in the shared monthly pool) and
 * the default is not Original, which turns transforms off.
 */
export function useImageUploadFormat() {
  const sessionPreferences = useState<ChatImageUploadPreferences | null>(
    'chat-input:image-upload-preferences',
    () => null,
  )
  const filePolicy = useState<FilePolicyResponse | null>(
    'chat-input:image-upload-policy',
    () => null,
  )
  const isPolicyLoading = useState<boolean>(
    'chat-input:image-upload-policy-loading',
    () => false,
  )
  const {
    imageUploadPreferences: savedPreferences,
    isSettingsLoaded,
    setImageUploadPreferences,
  } = useUserSetting()

  const isAvailable = computed<boolean>(() => {
    if (!filePolicy.value || !isSettingsLoaded.value) {
      return false
    }

    return savedPreferences.value.format !== 'original' && canTransformImages(
      filePolicy.value.policy,
      filePolicy.value.globalTransformRemainingMonth,
    )
  })

  const defaultPreferences = computed<ImageUploadPreferences>(() => {
    return savedPreferences.value
  })

  const selectedPreferences = computed<ChatImageUploadPreferences>(() => {
    if (sessionPreferences.value) {
      return sessionPreferences.value
    }

    const saved = savedPreferences.value

    return {
      ...saved,
      format: saved.format === 'original' ? 'webp' : saved.format,
    }
  })

  const isSessionChoice = computed<boolean>(() => {
    return sessionPreferences.value !== null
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

  function select(preferences: Partial<ChatImageUploadPreferences>) {
    const next: ChatImageUploadPreferences = {
      ...selectedPreferences.value,
      ...preferences,
    }

    sessionPreferences.value = isSameImageUploadPreferences(
      next,
      savedPreferences.value,
    )
      ? null
      : next
  }

  function selectFormat(format: ConvertedImageUploadFormat) {
    select({ format })
  }

  function selectMaxWidth(maxWidth: ImageUploadMaxWidth) {
    select({ maxWidth })
  }

  function selectQuality(quality: number) {
    select({ quality })
  }

  async function saveAsDefault() {
    const isSaved = await setImageUploadPreferences({
      ...selectedPreferences.value,
    })

    if (isSaved) {
      sessionPreferences.value = null
    }
  }

  /**
   * The headers for an image upload: the composer's choice when it differs
   * from the saved default, so the server applies exactly what the picker
   * shows. Nothing otherwise; the server then uses the saved default.
   */
  function getUploadHeaders(mediaType: string): Record<string, string> {
    const preferences = sessionPreferences.value

    if (
      !mediaType.startsWith('image/')
      || !isAvailable.value
      || !preferences
    ) {
      return {}
    }

    return {
      [IMAGE_UPLOAD_FORMAT_HEADER]: preferences.format,
      [IMAGE_UPLOAD_MAX_WIDTH_HEADER]: String(preferences.maxWidth),
      [IMAGE_UPLOAD_QUALITY_HEADER]: String(preferences.quality),
    }
  }

  return {
    isAvailable,
    selectedPreferences,
    defaultPreferences,
    isSessionChoice,
    sessionPreferences,
    loadPolicy,
    selectFormat,
    selectMaxWidth,
    selectQuality,
    saveAsDefault,
    getUploadHeaders,
  }
}
