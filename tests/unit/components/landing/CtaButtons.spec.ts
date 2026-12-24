import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterLink } from 'vue-router'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useUtmAttribution } from '../../../../app/composables/utm-attribution'
import CtaButtons from '../../../../app/components/landing/CtaButtons.vue'

const mocks = vi.hoisted(() => {
  return { track: vi.fn() }
})

mockNuxtImport('useLandingAnalytics', () => {
  return () => {
    return { track: mocks.track }
  }
})

let pushSpy: ReturnType<typeof vi.spyOn>

describe('CtaButtons.vue', () => {
  beforeEach(() => {
    clearNuxtState('utm-attribution')
    pushSpy = vi.spyOn(useRouter(), 'push').mockResolvedValue(undefined)
  })

  afterEach(() => {
    pushSpy.mockRestore()
  })

  it('renders a hash href as a plain anchor (native scroll, not NuxtLink)',
    async () => {
      const wrapper = await mountSuspended(CtaButtons, {
        props: { primary: { label: 'How it works', href: '#how-it-works' } },
      })

      const link = wrapper.get('a')

      expect(link.attributes('href')).toBe('#how-it-works')
      expect(link.attributes('target')).toBeUndefined()

      await link.trigger('click')

      expect(pushSpy).not.toHaveBeenCalled()
    })

  it('renders an internal path as a router link', async () => {
    const wrapper = await mountSuspended(CtaButtons, {
      props: { primary: { label: 'Start', href: '/signup' } },
      global: {
        stubs: { NuxtLink: false },
        components: { RouterLink },
      },
    })
    const link = wrapper.get('a')

    expect(link.attributes('href')).toBe('/signup')

    await link.trigger('click')

    expect(pushSpy).toHaveBeenCalledWith('/signup')
  })

  it('renders an external href as a new-tab anchor', async () => {
    const wrapper = await mountSuspended(CtaButtons, {
      props: {
        primary: { label: 'GitHub', href: 'https://github.com/besidka/besidka' },
      },
    })

    const link = wrapper.get('a')

    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(wrapper.text()).toContain('(opens in new tab)')
  })

  it('renders the secondary anchor button when provided', async () => {
    const wrapper = await mountSuspended(CtaButtons, {
      props: {
        primary: { label: 'Start chatting', href: '/signup' },
        secondary: { label: 'How it works', href: '#how-it-works' },
      },
    })

    const secondary = wrapper.get('a[href="#how-it-works"]')

    expect(secondary.text()).toContain('How it works')
  })

  it('tracks a cta_click on press', async () => {
    mocks.track.mockClear()

    const wrapper = await mountSuspended(CtaButtons, {
      props: { primary: { label: 'How it works', href: '#how-it-works' } },
    })

    await wrapper.get('a').trigger('click')

    expect(mocks.track).toHaveBeenCalledWith(
      'cta_click',
      { target: '#how-it-works' },
    )
  })

  it('decorates auth links with captured utm params', async () => {
    useUtmAttribution().captureUtmFromQuery({
      utm_source: 'x',
      utm_campaign: 'test',
    })

    const wrapper = await mountSuspended(CtaButtons, {
      props: {
        primary: { label: 'Start', href: '/signup' },
        secondary: { label: 'Pricing', href: '/byok' },
      },
    })

    expect(wrapper.get('a[href^="/signup"]').attributes('href')).toBe(
      '/signup?utm_source=x&utm_campaign=test',
    )
    expect(wrapper.find('a[href="/byok"]').exists()).toBe(true)
  })

  it('keeps the tracked target free of utm params', async () => {
    mocks.track.mockClear()
    useUtmAttribution().captureUtmFromQuery({ utm_source: 'x' })

    const wrapper = await mountSuspended(CtaButtons, {
      props: { primary: { label: 'Start', href: '/signup' } },
    })

    await wrapper.get('a').trigger('click')

    expect(mocks.track).toHaveBeenCalledWith(
      'cta_click',
      { target: '/signup' },
    )
  })
})
