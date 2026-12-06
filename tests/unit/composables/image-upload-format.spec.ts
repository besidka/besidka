import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import { useImageUploadFormat } from '../../../app/composables/image-upload-format'

const { fetchMock, setImageUploadPreferences } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  setImageUploadPreferences: vi.fn(),
}))

const saved = shallowRef<ImageUploadPreferences>({
  format: 'webp',
  maxWidth: 800,
  quality: 85,
})
const isSettingsLoaded = shallowRef<boolean>(true)

mockNuxtImport('$fetch', () => fetchMock)

mockNuxtImport('useUserSetting', () => {
  return () => ({
    imageUploadPreferences: computed(() => saved.value),
    isSettingsLoaded: computed(() => isSettingsLoaded.value),
    setImageUploadPreferences,
  })
})

function policyResponse(
  imageTransformLimitTotal: number | null,
  globalTransformRemainingMonth = 500,
) {
  return {
    policy: {
      tier: 'vip',
      maxStorageBytes: 1,
      maxFilesPerMessage: 10,
      maxMessageFilesBytes: 1,
      fileRetentionDays: 30,
      imageTransformLimitTotal,
      imageTransformUsedTotal: 0,
    },
    globalTransformRemainingMonth,
  }
}

async function setup(limit: number | null = 100, remaining = 500) {
  fetchMock.mockResolvedValue(policyResponse(limit, remaining))

  const composable = useImageUploadFormat()

  await composable.loadPolicy()

  return composable
}

describe('useImageUploadFormat', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setImageUploadPreferences.mockReset()
    saved.value = { format: 'webp', maxWidth: 800, quality: 85 }
    isSettingsLoaded.value = true
    useState('chat-input:image-upload-preferences').value = null
    useState('chat-input:image-upload-policy').value = null
  })

  it('is available only while transforms can run', async () => {
    expect((await setup(100)).isAvailable.value).toBe(true)
    expect((await setup(0)).isAvailable.value).toBe(false)
    expect((await setup(100, 0)).isAvailable.value).toBe(false)
  })

  it('is hidden while the saved default is Original', async () => {
    saved.value = { ...saved.value, format: 'original' }

    const composable = await setup()

    expect(composable.isAvailable.value).toBe(false)
    expect(composable.selectedPreferences.value.format).toBe('webp')
  })

  it('sends no headers while the choice is the saved default', async () => {
    const composable = await setup()

    expect(composable.getUploadHeaders('image/png')).toEqual({})
  })

  it('sends all three headers for a session choice on images only', async () => {
    const composable = await setup()

    composable.selectMaxWidth(2400)
    composable.selectQuality(95)

    expect(composable.isSessionChoice.value).toBe(true)
    expect(composable.getUploadHeaders('image/jpeg')).toEqual({
      'x-image-format': 'webp',
      'x-image-max-width': '2400',
      'x-image-quality': '95',
    })
    expect(composable.getUploadHeaders('application/pdf')).toEqual({})
  })

  it('clears the session choice once it matches the default again', async () => {
    const composable = await setup()

    composable.selectFormat('png')
    composable.selectFormat('webp')

    expect(composable.isSessionChoice.value).toBe(false)
  })

  it('saves the whole choice as the default and clears the session', async () => {
    setImageUploadPreferences.mockResolvedValue(true)

    const composable = await setup()

    composable.selectFormat('jpeg')
    composable.selectQuality(60)
    await composable.saveAsDefault()

    expect(setImageUploadPreferences).toHaveBeenCalledWith({
      format: 'jpeg',
      maxWidth: 800,
      quality: 60,
    })
    expect(composable.isSessionChoice.value).toBe(false)
  })

  it('keeps the session choice when the save fails', async () => {
    setImageUploadPreferences.mockResolvedValue(false)

    const composable = await setup()

    composable.selectFormat('png')
    await composable.saveAsDefault()

    expect(composable.isSessionChoice.value).toBe(true)
  })

  it('hides the picker when the policy cannot be read', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))

    const composable = useImageUploadFormat()

    await composable.loadPolicy()

    expect(composable.isAvailable.value).toBe(false)
  })
})
