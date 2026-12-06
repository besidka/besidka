import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import PolicySection from '../../../../../app/components/Profile/Storage/PolicySection.vue'

const { setImageUploadPreferences } = vi.hoisted(() => ({
  setImageUploadPreferences: vi.fn(),
}))

const saved = shallowRef<ImageUploadPreferences>({
  format: 'webp',
  maxWidth: 800,
  quality: 85,
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    imageUploadPreferences: computed(() => saved.value),
    isSettingsLoaded: computed(() => true),
    setImageUploadPreferences,
  })
})

const MEGABYTE = 1024 * 1024

function createStats(overrides: Record<string, unknown> = {}) {
  return {
    used: 0,
    total: 20 * MEGABYTE,
    percentage: 0,
    tier: 'vip',
    maxStorageBytes: 20 * MEGABYTE,
    maxFilesPerMessage: 10,
    maxMessageFilesBytes: 50 * MEGABYTE,
    fileRetentionDays: null,
    imageTransformLimitTotal: 100,
    imageTransformUsedTotal: 85,
    globalTransformRemainingMonth: 50,
    globalTransformLimitMonth: 1000,
    breakdown: { totalBytes: 0, categories: [] },
    ...overrides,
  }
}

async function mountSection(overrides: Record<string, unknown> = {}) {
  return mountSuspended(PolicySection, {
    props: { stats: createStats(overrides) as any },
  })
}

describe('Profile/Storage/PolicySection', () => {
  beforeEach(() => {
    saved.value = { format: 'webp', maxWidth: 800, quality: 85 }
    setImageUploadPreferences.mockReset()
    setImageUploadPreferences.mockImplementation(async (preferences) => {
      saved.value = { ...saved.value, ...preferences }

      return true
    })
  })

  it('shows the plan, the transforms used and the shared pool', async () => {
    const wrapper = await mountSection()

    expect(wrapper.get('[data-testid="storage-plan-tier"]').text())
      .toBe('VIP')
    expect(wrapper.get('[data-testid="storage-plan-transforms-text"]').text())
      .toBe('85 of 100 used')
    expect(wrapper.get('[data-testid="storage-plan-transforms-progress"]')
      .classes()).toContain('progress-warning')
    expect(wrapper.get('[data-testid="storage-plan-pool-text"]').text())
      .toBe('50 of 1000 left')
    expect(wrapper.get('[data-testid="storage-plan-pool-progress"]')
      .classes()).toContain('progress-warning')
    expect(wrapper.get('[data-testid="storage-plan-retention"]').text())
      .toBe('Kept until you delete them')
  })

  it('says Unlimited without a bar for an unlimited plan', async () => {
    const wrapper = await mountSection({ imageTransformLimitTotal: null })

    expect(wrapper.get('[data-testid="storage-plan-transforms-text"]').text())
      .toContain('Unlimited')
    expect(wrapper.find('[data-testid="storage-plan-transforms-progress"]')
      .exists()).toBe(false)
  })

  it('hides the transform settings without transforms in the plan', async () => {
    const wrapper = await mountSection({
      tier: 'free',
      imageTransformLimitTotal: 0,
    })

    expect(wrapper.get('[data-testid="storage-plan-tier"]').text())
      .toBe('Free')
    expect(wrapper.find('[data-testid="storage-plan-format"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="storage-plan-pool"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="storage-plan-transforms-plan"]').text())
      .toContain('Not in your plan')
  })

  it('saves the format and says what new images become', async () => {
    const wrapper = await mountSection()

    await wrapper.get('[data-testid="storage-plan-format-png"]')
      .setValue(true)
    await flushPromises()

    expect(setImageUploadPreferences).toHaveBeenCalledWith({ format: 'png' })
    expect(wrapper.get('[data-testid="storage-plan-format-status"]').text())
      .toBe('Saved. New images are saved as PNG · 800 px.')
  })

  it('saves the width', async () => {
    const wrapper = await mountSection()

    await wrapper.get('[data-testid="storage-plan-width-1600"]')
      .setValue(true)
    await flushPromises()

    expect(setImageUploadPreferences)
      .toHaveBeenCalledWith({ maxWidth: 1600 })
  })

  it('saves the quality when the slider is released', async () => {
    const wrapper = await mountSection()
    const slider = wrapper.get('[data-testid="storage-plan-quality-input"]')

    const sliderElement = slider.element as HTMLInputElement

    sliderElement.value = '95'
    await slider.trigger('input')

    expect(wrapper.get('[data-testid="storage-plan-quality-value"]').text())
      .toBe('95%')

    await slider.trigger('change')
    await flushPromises()

    expect(setImageUploadPreferences).toHaveBeenCalledWith({ quality: 95 })
  })

  it('disables quality for PNG, which is lossless', async () => {
    saved.value = { format: 'png', maxWidth: 800, quality: 85 }

    const wrapper = await mountSection()

    expect((wrapper.get('[data-testid="storage-plan-quality-input"]')
      .element as HTMLInputElement).disabled).toBe(true)
    expect(wrapper.get('[data-testid="storage-plan-quality-value"]').text())
      .toBe('Lossless')
  })

  it('hides width and quality when transforms are off', async () => {
    saved.value = { format: 'original', maxWidth: 800, quality: 85 }

    const wrapper = await mountSection()

    expect(wrapper.find('[data-testid="storage-plan-width"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="storage-plan-quality"]').exists())
      .toBe(false)
  })
})
