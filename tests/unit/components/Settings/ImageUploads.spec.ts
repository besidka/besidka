import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import ImageUploads from '../../../../app/components/Settings/ImageUploads.vue'

const { setImageUploadPreferences } = vi.hoisted(() => ({
  setImageUploadPreferences: vi.fn(),
}))

const saved = shallowRef<ImageUploadPreferences>({
  format: 'webp',
  maxWidth: 1600,
  quality: 85,
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    imageUploadPreferences: computed(() => saved.value),
    isSettingsLoaded: computed(() => true),
    setImageUploadPreferences,
  })
})

async function mountSettings(canTransform = true, inset = false) {
  const wrapper = await mountSuspended(ImageUploads, {
    props: {
      preferences: saved.value,
      canTransform,
      inset,
    },
  })

  return wrapper
}

function isChecked(wrapper: Awaited<ReturnType<typeof mountSettings>>,
  testId: string): boolean {
  return (wrapper.get(`[data-testid="${testId}"]`).element as HTMLInputElement)
    .checked
}

describe('Settings/ImageUploads', () => {
  beforeEach(() => {
    saved.value = { format: 'webp', maxWidth: 1600, quality: 85 }
    setImageUploadPreferences.mockReset()
    setImageUploadPreferences.mockResolvedValue(true)
  })

  it('shows the matching preset and what it does', async () => {
    const wrapper = await mountSettings()

    expect(isChecked(wrapper, 'image-upload-preset-balanced')).toBe(true)
    expect(wrapper.get('[data-testid="image-upload-summary"]').text())
      .toBe('Up to 1600 px wide, WebP at 85% quality. '
        + 'Good for most screenshots.')
    expect(wrapper.get('[data-testid="image-upload-custom"]')
      .element.closest('[data-open]')?.getAttribute('data-open'))
      .toBe('false')
  })

  it('spaces the inset picker like the tools menu sections', async () => {
    const wrapper = await mountSettings(true, true)
    const root = wrapper.get('[data-testid="image-upload-settings"]')

    expect(root.classes()).toEqual(expect.arrayContaining([
      'px-2',
      'pt-1',
      'pb-1.5',
    ]))
    expect(root.classes().some((name) => {
      return name.startsWith('gap-')
    })).toBe(false)
    expect(wrapper.get('[data-testid="image-upload-summary"]').classes())
      .toContain('mt-1.5')
    expect(wrapper.get('[data-testid="image-upload-status"]').classes())
      .toContain('sr-only')
    expect(wrapper.get('[data-testid="image-upload-custom"]').classes())
      .toContain('pt-3')
  })

  it('saves all three values of a preset at once', async () => {
    const wrapper = await mountSettings()

    await wrapper.get('[data-testid="image-upload-preset-small"]')
      .setValue(true)
    await flushPromises()

    expect(setImageUploadPreferences).toHaveBeenCalledWith({
      format: 'webp',
      maxWidth: 800,
      quality: 80,
    })
    expect(wrapper.get('[data-testid="image-upload-status"]').text())
      .toBe('Saved for your next uploads.')
  })

  it('opens Custom without saving anything', async () => {
    const wrapper = await mountSettings()

    await wrapper.get('[data-testid="image-upload-preset-custom"]')
      .setValue(true)

    expect(setImageUploadPreferences).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="image-upload-custom"]')
      .element.closest('[data-open]')?.getAttribute('data-open'))
      .toBe('true')
  })

  it('shows Custom for values that match no preset', async () => {
    saved.value = { format: 'png', maxWidth: 2400, quality: 85 }

    const wrapper = await mountSettings()

    expect(isChecked(wrapper, 'image-upload-preset-custom')).toBe(true)
    expect(wrapper.text()).toContain(
      'PNG adds no compression loss. Scaling down still removes detail.',
    )
    expect(wrapper.find('[data-testid="image-upload-quality-input"]')
      .exists()).toBe(false)
  })

  it('saves one value from Custom', async () => {
    saved.value = { format: 'jpeg', maxWidth: 800, quality: 70 }

    const wrapper = await mountSettings()

    await wrapper.get('[data-testid="image-upload-width-2400"]')
      .setValue(true)
    await flushPromises()

    expect(setImageUploadPreferences)
      .toHaveBeenCalledWith({ maxWidth: 2400 })

    const slider = wrapper.get('[data-testid="image-upload-quality-input"]')

    ;(slider.element as HTMLInputElement).value = '95'
    await slider.trigger('input')

    expect(wrapper.get('[data-testid="image-upload-quality-value"]').text())
      .toBe('95%')

    await slider.trigger('change')
    await flushPromises()

    expect(setImageUploadPreferences).toHaveBeenCalledWith({ quality: 95 })
  })

  it('hides size and quality for Original', async () => {
    saved.value = { format: 'original', maxWidth: 1600, quality: 85 }

    const wrapper = await mountSettings()

    expect(wrapper.find('[data-testid="image-upload-width-800"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="image-upload-quality-input"]')
      .exists()).toBe(false)
    expect(wrapper.get('[data-testid="image-upload-summary"]').text())
      .toBe('Kept exactly as you upload them.')
  })

  it('says when no transforms are left', async () => {
    const wrapper = await mountSettings(false)

    expect(wrapper.find('[data-testid="image-upload-no-transforms"]')
      .exists()).toBe(true)
  })

  it('clears the status when the save fails', async () => {
    setImageUploadPreferences.mockResolvedValue(false)

    const wrapper = await mountSettings()

    await wrapper.get('[data-testid="image-upload-preset-sharp"]')
      .setValue(true)
    await flushPromises()

    expect(wrapper.get('[data-testid="image-upload-status"]').text())
      .toBe('')
  })
})
