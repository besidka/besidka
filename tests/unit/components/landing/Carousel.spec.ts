import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import Carousel from '../../../../app/components/landing/Carousel.vue'

const INTERVAL_MS = 1000
const ITEMS = [
  { src: '/one.png', alt: 'One' },
  { src: '/two.png', alt: 'Two' },
  { src: '/three.png', alt: 'Three' },
  { src: '/four.png', alt: 'Four' },
]

let isDocumentHidden = false
let wrapper: VueWrapper | undefined

function changeVisibility(hidden: boolean) {
  isDocumentHidden = hidden
  document.dispatchEvent(new Event('visibilitychange'))
}

function getToggleLabel() {
  const toggle = wrapper!.find(
    'button[aria-label="Pause carousel"], button[aria-label="Play carousel"]',
  )

  return toggle.attributes('aria-label')
}

function clickToggle() {
  return wrapper!.find(
    'button[aria-label="Pause carousel"], button[aria-label="Play carousel"]',
  ).trigger('click')
}

function getActiveSlideNumber() {
  const counter = wrapper!.find('[data-testid="carousel-counter"]').text()

  return Number(counter.split('/')[0]!.trim())
}

async function swipe(fromX: number, toX: number, deltaY: number) {
  const slides = wrapper!.find('[data-testid="carousel-slides"]')

  await slides.trigger('touchstart', {
    touches: [{ clientX: fromX, clientY: 300 }],
  })
  await slides.trigger('touchend', {
    changedTouches: [{ clientX: toX, clientY: 300 + deltaY }],
  })
}

function createTouchEvent(
  type: string,
  listName: 'touches' | 'changedTouches',
  clientX: number,
) {
  const event = new Event(type, { bubbles: true })

  Object.defineProperty(event, listName, {
    value: [{ clientX, clientY: 300 }],
  })
  Object.defineProperty(
    event,
    listName === 'touches' ? 'changedTouches' : 'touches',
    { value: [] },
  )

  return event
}

async function mountCarousel() {
  wrapper = await mountSuspended(Carousel, {
    props: {
      items: ITEMS,
      autoplay: true,
      intervalMs: INTERVAL_MS,
    },
  })
}

describe('landing/Carousel.vue autoplay', () => {
  beforeEach(() => {
    isDocumentHidden = false
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => isDocumentHidden,
    })
    vi.stubGlobal('matchMedia', (query: string) => {
      return {
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }
    })
    vi.useFakeTimers()
  })

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(document, 'hidden')
  })

  it('starts playing on mount and advances slides', async () => {
    await mountCarousel()

    expect(getToggleLabel()).toBe('Pause carousel')
    expect(getActiveSlideNumber()).toBe(1)

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    expect(getActiveSlideNumber()).toBe(2)
  })

  it('does not stack intervals on repeated visible events', async () => {
    await mountCarousel()

    changeVisibility(false)
    changeVisibility(false)

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    expect(getActiveSlideNumber()).toBe(2)
  })

  it('stops advancing after pause even when visible fired earlier', async () => {
    await mountCarousel()

    changeVisibility(false)
    await clickToggle()

    expect(getToggleLabel()).toBe('Play carousel')

    const slideAtPause = getActiveSlideNumber()

    await vi.advanceTimersByTimeAsync(INTERVAL_MS * 5)

    expect(getActiveSlideNumber()).toBe(slideAtPause)
  })

  it('keeps the toggle label in sync with the running interval', async () => {
    await mountCarousel()

    changeVisibility(false)
    changeVisibility(false)
    await clickToggle()
    await clickToggle()

    expect(getToggleLabel()).toBe('Pause carousel')

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    expect(getActiveSlideNumber()).toBe(2)
  })

  it('resumes after hide and show when it was playing', async () => {
    await mountCarousel()

    changeVisibility(true)

    await vi.advanceTimersByTimeAsync(INTERVAL_MS * 3)

    expect(getActiveSlideNumber()).toBe(1)

    changeVisibility(false)
    await wrapper!.vm.$nextTick()

    expect(getToggleLabel()).toBe('Pause carousel')

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    expect(getActiveSlideNumber()).toBe(2)
  })

  it('keeps an explicit user pause across hide and show', async () => {
    await mountCarousel()

    await clickToggle()
    changeVisibility(true)
    changeVisibility(false)
    await wrapper!.vm.$nextTick()

    expect(getToggleLabel()).toBe('Play carousel')

    await vi.advanceTimersByTimeAsync(INTERVAL_MS * 5)

    expect(getActiveSlideNumber()).toBe(1)
  })

  it('plays again after the user presses play following a pause', async () => {
    await mountCarousel()

    await clickToggle()
    changeVisibility(true)
    changeVisibility(false)
    await clickToggle()

    expect(getToggleLabel()).toBe('Pause carousel')

    await vi.advanceTimersByTimeAsync(INTERVAL_MS)

    expect(getActiveSlideNumber()).toBe(2)

    changeVisibility(true)
    changeVisibility(false)
    await wrapper!.vm.$nextTick()

    expect(getToggleLabel()).toBe('Pause carousel')
  })

  it('shows a slide counter instead of one dot per slide', async () => {
    await mountCarousel()

    const counter = wrapper!.find('[data-testid="carousel-counter"]')

    expect(counter.text()).toBe(`1 / ${ITEMS.length}`)
    expect(wrapper!.findAll('button[aria-label^="Go to slide"]')).toHaveLength(0)

    await wrapper!.find('button[aria-label="Next slide"]').trigger('click')

    expect(counter.text()).toBe(`2 / ${ITEMS.length}`)
  })

  it('moves one slide per horizontal swipe in either direction', async () => {
    await mountCarousel()

    await swipe(200, 100, 0)

    expect(getActiveSlideNumber()).toBe(2)

    await swipe(100, 220, 0)

    expect(getActiveSlideNumber()).toBe(1)

    await swipe(100, 220, 0)

    expect(getActiveSlideNumber()).toBe(ITEMS.length)
  })

  it('ignores short and mostly vertical swipes', async () => {
    await mountCarousel()

    await swipe(200, 180, 0)
    await swipe(200, 140, 120)

    expect(getActiveSlideNumber()).toBe(1)
  })

  it('restarts the autoplay timer after a swipe', async () => {
    await mountCarousel()

    await vi.advanceTimersByTimeAsync(INTERVAL_MS - 100)
    await swipe(200, 100, 0)

    expect(getActiveSlideNumber()).toBe(2)

    await vi.advanceTimersByTimeAsync(INTERVAL_MS - 100)

    expect(getActiveSlideNumber()).toBe(2)

    await vi.advanceTimersByTimeAsync(100)

    expect(getActiveSlideNumber()).toBe(3)
  })

  it('keeps every caption in one cell so the controls do not move', async () => {
    wrapper = await mountSuspended(Carousel, {
      props: {
        items: [
          { src: '/one.png', alt: 'One', caption: 'First caption' },
          { src: '/two.png', alt: 'Two', caption: 'A much longer caption' },
        ],
      },
    })

    const captions = wrapper.findAll('[data-testid="carousel-caption"]')
    const hiddenCaptions = wrapper.findAll(
      '[data-testid="carousel-caption-hidden"]',
    )

    expect(captions).toHaveLength(1)
    expect(captions[0]!.text()).toBe('First caption')
    expect(captions[0]!.classes()).not.toContain('invisible')
    expect(hiddenCaptions).toHaveLength(1)
    expect(hiddenCaptions[0]!.classes()).toContain('invisible')
    expect(hiddenCaptions[0]!.attributes('aria-hidden')).toBe('true')
    expect(hiddenCaptions[0]!.classes()).toEqual(
      expect.arrayContaining(['col-start-1', 'row-start-1']),
    )
    expect(
      wrapper.find('[data-testid="carousel-slides"]').text(),
    ).not.toContain('caption')

    await wrapper.find('button[aria-label="Next slide"]').trigger('click')

    expect(
      wrapper.find('[data-testid="carousel-caption"]').text(),
    ).toBe('A much longer caption')
  })

  it('slides the viewer like the page and syncs the page on close', async () => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute('open', '')
      }
    }

    wrapper = await mountSuspended(Carousel, {
      props: {
        items: ITEMS,
        autoplay: true,
        intervalMs: INTERVAL_MS,
      },
      global: { stubs: { Teleport: true } },
    })
    await clickToggle()

    await wrapper.find('button[aria-label="Enlarge image: One"]')
      .trigger('click')
    await flushPromises()

    const getTrackStyle = () => {
      return wrapper!.find('[data-testid="carousel-lightbox-track"]')
        .attributes('style')
    }

    expect(getTrackStyle()).toContain('translateX(-100%)')

    await wrapper.find('button[aria-label="Next image"]').trigger('click')

    expect(getTrackStyle()).toContain('translateX(-200%)')

    const image = wrapper.find('[data-testid="carousel-lightbox-image"]')

    image.element.dispatchEvent(
      createTouchEvent('touchstart', 'touches', 200),
    )
    image.element.dispatchEvent(
      createTouchEvent('touchend', 'changedTouches', 80),
    )
    await flushPromises()

    expect(getTrackStyle()).toContain('translateX(-300%)')

    await wrapper.find('dialog').trigger('close')

    expect(getActiveSlideNumber()).toBe(3)
  })

  it('wraps from the last slide to the first with one forward step', async () => {
    await mountCarousel()
    await clickToggle()

    const getTrack = () => {
      return wrapper!.find('[data-testid="carousel-track"]')
    }

    for (let step = 1; step < ITEMS.length; step++) {
      await wrapper!.find('button[aria-label="Next slide"]').trigger('click')
    }

    await vi.advanceTimersByTimeAsync(400)

    expect(getActiveSlideNumber()).toBe(ITEMS.length)
    expect(getTrack().attributes('style'))
      .toContain(`translateX(-${ITEMS.length * 100}%)`)

    await wrapper!.find('button[aria-label="Next slide"]').trigger('click')

    expect(getActiveSlideNumber()).toBe(1)
    expect(getTrack().attributes('style'))
      .toContain(`translateX(-${(ITEMS.length + 1) * 100}%)`)
    expect(getTrack().classes()).toContain('transition-transform')

    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()

    expect(getActiveSlideNumber()).toBe(1)
    expect(getTrack().attributes('style')).toContain('translateX(-100%)')
  })

  it('changes slides with the arrow keys anywhere in the carousel', async () => {
    await mountCarousel()
    await clickToggle()

    const root = wrapper!.find('[aria-roledescription="carousel"]')

    await root.trigger('keydown', { key: 'ArrowRight' })

    expect(getActiveSlideNumber()).toBe(2)

    await root.trigger('keydown', { key: 'ArrowLeft' })
    await root.trigger('keydown', { key: 'ArrowLeft' })

    expect(getActiveSlideNumber()).toBe(ITEMS.length)
  })

  it('hides the controls when there is only one image', async () => {
    wrapper = await mountSuspended(Carousel, {
      props: {
        items: [{ src: '/one.png', alt: 'One' }],
        autoplay: true,
      },
    })

    expect(wrapper.find('[data-testid="carousel-counter"]').exists())
      .toBe(false)
    expect(wrapper.find('button[aria-label="Next slide"]').exists())
      .toBe(false)
    expect(
      wrapper.find('[data-testid="carousel-slides"]')
        .findAll('[aria-roledescription="slide"]'),
    ).toHaveLength(1)
  })

  it('jumps from the clone to the real slide when the move ends', async () => {
    await mountCarousel()
    await clickToggle()

    const track = () => {
      return wrapper!.find('[data-testid="carousel-track"]')
    }

    await wrapper!.find('button[aria-label="Previous slide"]').trigger('click')

    expect(track().attributes('style')).toContain('translateX(-0%)')

    await track().trigger('transitionend')
    await flushPromises()

    expect(track().attributes('style'))
      .toContain(`translateX(-${ITEMS.length * 100}%)`)
    expect(getActiveSlideNumber()).toBe(ITEMS.length)
  })
})
