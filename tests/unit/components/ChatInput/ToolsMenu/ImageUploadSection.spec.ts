import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageUploadPreferences } from '#shared/utils/image-upload-format'
import ImageUploadSection from '../../../../../app/components/ChatInput/ToolsMenu/ImageUploadSection.vue'
import type { ChatImageUploadPreferences } from '../../../../../app/composables/image-upload-format'

const mocks = vi.hoisted(() => ({
  selectFormat: vi.fn(),
  selectMaxWidth: vi.fn(),
  selectQuality: vi.fn(),
  saveAsDefault: vi.fn(),
}))

mockNuxtImport('useImageUploadFormat', () => {
  return () => mocks
})

const DEFAULTS: ImageUploadPreferences = {
  format: 'webp',
  maxWidth: 800,
  quality: 85,
}

async function mountSection(
  selected: ChatImageUploadPreferences = { ...DEFAULTS, format: 'webp' },
  defaults: ImageUploadPreferences = DEFAULTS,
) {
  return mountSuspended(ImageUploadSection, {
    props: { selected, defaults },
  })
}

describe('ChatInput/ToolsMenu/ImageUploadSection', () => {
  beforeEach(() => {
    for (const mock of Object.values(mocks)) {
      mock.mockReset()
    }
  })

  it('says the default when the choice matches it', async () => {
    const wrapper = await mountSection()

    expect(wrapper.get('[data-testid="image-upload-default-caption"]').text())
      .toBe('WebP · 800 px · 85% is your default')
    expect((wrapper.get('[data-testid="image-upload-format-webp"]')
      .element as HTMLInputElement).checked).toBe(true)
    expect((wrapper.get('[data-testid="image-upload-width-800"]')
      .element as HTMLInputElement).checked).toBe(true)
  })

  it('picks a format and a width for this session', async () => {
    const wrapper = await mountSection()

    await wrapper.get('[data-testid="image-upload-format-png"]')
      .trigger('change')
    await wrapper.get('[data-testid="image-upload-width-2400"]')
      .trigger('change')

    expect(mocks.selectFormat).toHaveBeenCalledWith('png')
    expect(mocks.selectMaxWidth).toHaveBeenCalledWith(2400)
  })

  it('picks the quality when the slider is released', async () => {
    const wrapper = await mountSection()
    const slider = wrapper.get('[data-testid="image-upload-quality-input"]')

    const sliderElement = slider.element as HTMLInputElement

    sliderElement.value = '70'
    await slider.trigger('input')

    expect(wrapper.get('[data-testid="image-upload-quality-value"]').text())
      .toBe('70%')
    expect(mocks.selectQuality).not.toHaveBeenCalled()

    await slider.trigger('change')

    expect(mocks.selectQuality).toHaveBeenCalledWith(70)
  })

  it('turns quality off for PNG', async () => {
    const wrapper = await mountSection({ ...DEFAULTS, format: 'png' })

    expect((wrapper.get('[data-testid="image-upload-quality-input"]')
      .element as HTMLInputElement).disabled).toBe(true)
    expect(wrapper.get('[data-testid="image-upload-quality-value"]').text())
      .toBe('Lossless')
  })

  it('offers to save a session choice as the default', async () => {
    mocks.saveAsDefault.mockResolvedValue(undefined)

    const wrapper = await mountSection({
      format: 'png',
      maxWidth: 1600,
      quality: 85,
    })

    expect(wrapper.get('[data-testid="image-upload-default-caption"]').text())
      .toContain('Your default is WebP · 800 px · 85%')

    await wrapper.get('[data-testid="image-upload-save-default-button"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.saveAsDefault).toHaveBeenCalledTimes(1)
  })
})
