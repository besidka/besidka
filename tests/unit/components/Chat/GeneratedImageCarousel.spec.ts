import type { FileUIPart } from 'ai'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GeneratedImageCarousel from '../../../../app/components/Chat/GeneratedImageCarousel.vue'

const mocks = vi.hoisted(() => ({
  useFileInputSupport: vi.fn(),
}))

mockNuxtImport('useFileInputSupport', () => mocks.useFileInputSupport)

function imagePart(name: string): FileUIPart {
  return {
    type: 'file',
    mediaType: 'image/png',
    filename: name,
    url: `/files/${name}?generated=1`,
  }
}

function setScrollMetrics(
  element: HTMLElement,
  metrics: { scrollWidth: number, clientWidth: number, scrollLeft: number },
) {
  Object.defineProperty(element, 'scrollWidth', {
    configurable: true,
    value: metrics.scrollWidth,
  })
  Object.defineProperty(element, 'clientWidth', {
    configurable: true,
    value: metrics.clientWidth,
  })
  element.scrollLeft = metrics.scrollLeft
}

async function mountCarousel(count = 4) {
  return await mountSuspended(GeneratedImageCarousel, {
    props: {
      messageRole: 'assistant',
      parts: Array.from({ length: count }, (_value, index) => {
        return imagePart(`crop-${index + 1}.png`)
      }),
    },
  })
}

describe('Chat/GeneratedImageCarousel', () => {
  beforeEach(() => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get')
      .mockReturnValue(false)
    useState<number>('image-preview-guard-count', () => 0).value = 0
    mocks.useFileInputSupport.mockReturnValue({
      isImageInputSupported: shallowRef(true),
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows every image as a slide with its own card', async () => {
    const wrapper = await mountCarousel(4)
    const region = wrapper.get('[data-testid="generated-image-carousel"]')
    const items = wrapper.findAll(
      '[data-testid="generated-image-carousel-item"]',
    )

    expect(region.attributes('aria-label')).toBe('4 images')
    expect(region.attributes('aria-roledescription')).toBe('carousel')
    expect(wrapper.get('[data-testid="generated-image-carousel-count"]')
      .text()).toBe('4 images')
    expect(items).toHaveLength(4)
    expect(items[1]!.attributes('aria-label')).toBe('2 of 4')
    expect(wrapper.findAll('[data-testid="generated-image-ready"]'))
      .toHaveLength(4)
    expect(wrapper.findAll('[data-testid="generated-image-download"]')
      .map(link => link.attributes('aria-label')))
      .toEqual([
        'Download crop-1.png',
        'Download crop-2.png',
        'Download crop-3.png',
        'Download crop-4.png',
      ])
  })

  it('turns on the arrow toward hidden images and moves by one view', async () => {
    const wrapper = await mountCarousel(6)
    const track = wrapper.get('[data-testid="generated-image-carousel-track"]')
    const element = track.element as HTMLElement
    const scrollBy = vi.fn()

    expect(wrapper.find('[data-testid="generated-image-carousel-next"]')
      .exists()).toBe(false)

    element.scrollBy = scrollBy as never
    setScrollMetrics(element, {
      scrollWidth: 1500,
      clientWidth: 500,
      scrollLeft: 0,
    })
    await track.trigger('scroll')
    await flushPromises()

    expect(wrapper.get('[data-testid="generated-image-carousel-previous"]')
      .attributes('disabled')).toBeDefined()

    const next = wrapper.get('[data-testid="generated-image-carousel-next"]')

    expect(next.attributes('aria-label')).toBe('Next images')
    expect(next.attributes('disabled')).toBeUndefined()
    await next.trigger('click')

    expect(scrollBy).toHaveBeenCalledWith(
      expect.objectContaining({ left: 400 }),
    )

    setScrollMetrics(element, {
      scrollWidth: 1500,
      clientWidth: 500,
      scrollLeft: 1000,
    })
    await track.trigger('scroll')
    await flushPromises()

    expect(wrapper.get('[data-testid="generated-image-carousel-next"]')
      .attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="generated-image-carousel-previous"]')
      .trigger('click')

    expect(scrollBy).toHaveBeenLastCalledWith(
      expect.objectContaining({ left: -400 }),
    )
  })

  it('leaves a vertical mouse wheel to the page', async () => {
    const wrapper = await mountCarousel(6)
    const track = wrapper.get('[data-testid="generated-image-carousel-track"]')
    const element = track.element as HTMLElement

    setScrollMetrics(element, {
      scrollWidth: 1500,
      clientWidth: 500,
      scrollLeft: 0,
    })

    const wheel = new WheelEvent('wheel', { deltaY: 120, cancelable: true })

    element.dispatchEvent(wheel)

    expect(element.scrollLeft).toBe(0)
    expect(wheel.defaultPrevented).toBe(false)
  })

  it('fades both edges in the middle of the row', async () => {
    const wrapper = await mountCarousel(6)
    const track = wrapper.get('[data-testid="generated-image-carousel-track"]')

    setScrollMetrics(track.element as HTMLElement, {
      scrollWidth: 1500,
      clientWidth: 500,
      scrollLeft: 500,
    })
    await track.trigger('scroll')
    await flushPromises()

    expect(track.attributes('style')).toContain(
      'linear-gradient(to right, transparent 0, #000 1.75rem, '
      + '#000 calc(100% - 1.75rem), transparent 100%)',
    )
  })
})
