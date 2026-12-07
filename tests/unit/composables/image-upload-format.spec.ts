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
  maxWidth: 1600,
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
  imageTransformUsedTotal = 0,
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
      imageTransformUsedTotal,
    },
    globalTransformRemainingMonth,
  }
}

async function setup(
  limit: number | null = 100,
  used = 0,
  remaining = 500,
) {
  fetchMock.mockResolvedValue(policyResponse(limit, used, remaining))

  const composable = useImageUploadFormat()

  await composable.loadPolicy()

  return composable
}

describe('useImageUploadFormat', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    setImageUploadPreferences.mockReset()
    saved.value = { format: 'webp', maxWidth: 1600, quality: 85 }
    isSettingsLoaded.value = true
    useState('image-uploads:policy').value = null
  })

  it('is available while transforms are in the plan', async () => {
    expect((await setup(100)).isAvailable.value).toBe(true)
    expect((await setup(null)).isAvailable.value).toBe(true)
    expect((await setup(0)).isAvailable.value).toBe(false)
  })

  it('stays available with no slots left, but cannot transform', async () => {
    const composable = await setup(100, 100)

    expect(composable.isAvailable.value).toBe(true)
    expect(composable.canTransform.value).toBe(false)
    expect((await setup(100, 0, 0)).canTransform.value).toBe(false)
  })

  it('stays available while the default is Original', async () => {
    saved.value = { ...saved.value, format: 'original' }

    expect((await setup()).isAvailable.value).toBe(true)
  })

  it('waits for the settings before it shows', async () => {
    isSettingsLoaded.value = false

    expect((await setup()).isAvailable.value).toBe(false)
  })

  it('saves through the user settings', async () => {
    setImageUploadPreferences.mockResolvedValue(true)

    const composable = await setup()

    await expect(composable.savePreferences({ quality: 60 }))
      .resolves.toBe(true)
    expect(setImageUploadPreferences).toHaveBeenCalledWith({ quality: 60 })
  })

  it('hides the settings when the policy cannot be read', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))

    const composable = useImageUploadFormat()

    await composable.loadPolicy()

    expect(composable.isAvailable.value).toBe(false)
  })
})
