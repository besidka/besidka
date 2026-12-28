import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import LandingFooter from '../../../app/components/LandingFooter.vue'

const mocks = vi.hoisted(() => ({
  useCookieConsentUi: vi.fn(),
  expand: vi.fn(),
  keyGuides: [] as Array<{
    path: string
    shortTitle: string
    provider: string
  }>,
  queryCollection: vi.fn(),
}))

mockNuxtImport('useCookieConsentUi', () => mocks.useCookieConsentUi)
mockNuxtImport('queryCollection', () => mocks.queryCollection)

const COOKIE_SETTINGS = '[data-testid="footer-cookie-settings"]'

describe('LandingFooter.vue', () => {
  beforeEach(() => {
    mocks.expand.mockReset()
    mocks.useCookieConsentUi.mockReset()
    mocks.useCookieConsentUi.mockReturnValue({ expand: mocks.expand })
    mocks.keyGuides = []
    mocks.queryCollection.mockReset()
    mocks.queryCollection.mockImplementation(() => {
      const query = {
        select: () => query,
        order: () => query,
        all: async () => mocks.keyGuides,
      }

      return query
    })
  })

  it('renders a Cookie settings button that opens a dialog', async () => {
    const wrapper = await mountSuspended(LandingFooter)
    const button = wrapper.get(COOKIE_SETTINGS)

    expect(button.element.tagName).toBe('BUTTON')
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('aria-haspopup')).toBe('dialog')
    expect(button.text()).toBe('Cookie settings')

    wrapper.unmount()
  })

  it('does not touch the consent UI composable while rendering', async () => {
    const wrapper = await mountSuspended(LandingFooter)

    expect(mocks.useCookieConsentUi).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('expands the consent settings on click, anchored to the button',
    async () => {
      const wrapper = await mountSuspended(LandingFooter)
      const button = wrapper.get(COOKIE_SETTINGS)

      await button.trigger('click')

      expect(mocks.useCookieConsentUi).toHaveBeenCalledTimes(1)
      expect(mocks.expand).toHaveBeenCalledTimes(1)
      expect(mocks.expand).toHaveBeenCalledWith({
        userInitiated: true,
        trigger: button.element,
      })

      wrapper.unmount()
    })

  it('links the shared help page from every landing-layout page',
    async () => {
      const wrapper = await mountSuspended(LandingFooter, {
        global: {
          stubs: {
            NuxtLink: {
              props: ['to'],
              template: '<a :href="to"><slot /></a>',
            },
          },
        },
      })
      const link = wrapper.get('[data-testid="landing-footer-help-link"]')

      expect(link.attributes('href')).toBe('/help')
      expect(link.text()).toBe('Help')

      wrapper.unmount()
    })

  it('links the BYOK guide from every landing-layout page', async () => {
    const wrapper = await mountSuspended(LandingFooter, {
      global: {
        stubs: {
          NuxtLink: {
            props: ['to'],
            template: '<a :href="to"><slot /></a>',
          },
        },
      },
    })
    const link = wrapper.get('[data-testid="landing-footer-byok-link"]')

    expect(link.attributes('href')).toBe('/byok')
    expect(link.text()).toBe('BYOK guide')

    wrapper.unmount()
  })

  it('links the memory guide from every landing-layout page', async () => {
    const wrapper = await mountSuspended(LandingFooter, {
      global: {
        stubs: {
          NuxtLink: {
            props: ['to'],
            template: '<a :href="to"><slot /></a>',
          },
        },
      },
    })
    const link = wrapper.get('[data-testid="landing-footer-memory-link"]')

    expect(link.attributes('href')).toBe('/memory')
    expect(link.text()).toBe('Memory guide')

    wrapper.unmount()
  })

  describe('key guide links', () => {
    const linkStub = {
      NuxtLink: {
        props: ['to'],
        template: '<a :href="to"><slot /></a>',
      },
    }

    const guides = [
      {
        path: '/guides/gemini-api-key',
        shortTitle: 'Gemini',
        provider: 'google',
      },
      {
        path: '/guides/google-oauth-client',
        shortTitle: 'Google client',
        provider: 'google-oauth-client',
      },
      {
        path: '/guides/openai-api-key',
        shortTitle: 'OpenAI',
        provider: 'openai',
      },
    ]

    function getHrefs(wrapper: any, testId: string): string[] {
      return wrapper
        .findAll(`[data-testid="${testId}"] a`)
        .map((link: any) => link.attributes('href'))
    }

    it('shows only the main guides when there are no key guides',
      async () => {
        const wrapper = await mountSuspended(LandingFooter, {
          global: { stubs: linkStub },
        })

        expect(mocks.queryCollection).toHaveBeenCalledWith('keyGuides')
        expect(getHrefs(wrapper, 'landing-footer-guides'))
          .toEqual(['/help', '/byok', '/memory'])
        expect(wrapper.find('[data-testid="landing-footer-keys"]').exists())
          .toBe(false)
        expect(
          wrapper.find('[data-testid="landing-footer-mobile-keys"]').exists(),
        ).toBe(false)

        wrapper.unmount()
      })

    it('lists provider guides under API keys and other guides under Guides, '
      + 'the same in the columns and in the phone sections', async () => {
      mocks.keyGuides = guides

      const wrapper = await mountSuspended(LandingFooter, {
        global: { stubs: linkStub },
      })

      for (const prefix of ['landing-footer', 'landing-footer-mobile']) {
        expect(getHrefs(wrapper, `${prefix}-guides`)).toEqual([
          '/help',
          '/byok',
          '/memory',
          '/guides/google-oauth-client',
        ])
        expect(getHrefs(wrapper, `${prefix}-keys`)).toEqual([
          '/guides/gemini-api-key',
          '/guides/openai-api-key',
        ])
      }

      wrapper.unmount()
    })

    it('shows the short name and keeps "API key" for screen readers and '
      + 'search engines', async () => {
      mocks.keyGuides = guides

      const wrapper = await mountSuspended(LandingFooter, {
        global: { stubs: linkStub },
      })
      const geminiLink = wrapper.get(
        '[data-testid="landing-footer-guide-link-gemini-api-key"]',
      )
      const googleClientLink = wrapper.get(
        '[data-testid="landing-footer-guide-link-google-oauth-client"]',
      )

      expect(geminiLink.text()).toBe('Gemini API key')
      expect(geminiLink.get('.sr-only').text()).toBe('API key')
      expect(googleClientLink.text()).toBe('Google client')

      wrapper.unmount()
    })

    it('puts the provider logo before every API key link, the same in the '
      + 'column and in the phone section, and none before other guides',
    async () => {
      mocks.keyGuides = guides

      const wrapper = await mountSuspended(LandingFooter, {
        global: { stubs: linkStub },
      })

      for (const prefix of ['landing-footer', 'landing-footer-mobile']) {
        const keys = wrapper.get(`[data-testid="${prefix}-keys"]`)
        const logos = keys.findAllComponents({ name: 'ProviderIcon' })

        expect(logos.map((logo: any) => logo.props('providerId')))
          .toEqual(['google', 'openai'])

        for (const link of keys.findAll('a')) {
          const logo = link.element.firstElementChild

          expect(logo?.getAttribute('aria-hidden')).toBe('true')
          expect(logo?.textContent).toBe('')
        }

        expect(
          wrapper.get(`[data-testid="${prefix}-guides"]`)
            .findAllComponents({ name: 'ProviderIcon' }),
        ).toHaveLength(0)
      }

      wrapper.unmount()
    })

    it('keeps the phone sections closed until they are opened', async () => {
      mocks.keyGuides = guides

      const wrapper = await mountSuspended(LandingFooter, {
        global: { stubs: linkStub },
      })
      const sections = wrapper.findAll('details')

      expect(sections.map((section: any) => section.get('summary').text()))
        .toEqual(['Guides', 'API keys'])

      for (const section of sections) {
        expect(section.attributes('open')).toBeUndefined()
      }

      wrapper.unmount()
    })

    it('still renders the footer when the guides query fails', async () => {
      mocks.queryCollection.mockImplementation(() => {
        throw new Error('content database unavailable')
      })

      const wrapper = await mountSuspended(LandingFooter, {
        global: { stubs: linkStub },
      })

      expect(
        wrapper.find('[data-testid="landing-footer-byok-link"]').exists(),
      ).toBe(true)

      wrapper.unmount()
    })
  })

  it('keeps the legal links and Cookie settings outside the phone sections',
    async () => {
      const wrapper = await mountSuspended(LandingFooter)
      const legalNav = wrapper.get('nav[aria-label="Legal links"]')

      expect(legalNav.element.closest('details')).toBeNull()
      expect(legalNav.find(COOKIE_SETTINGS).exists()).toBe(true)
      expect(legalNav.get(COOKIE_SETTINGS).classes()).toContain('text-start')

      wrapper.unmount()
    })

  it('links the name of the author to the portfolio', async () => {
    const wrapper = await mountSuspended(LandingFooter)
    const nameLink = wrapper.findAll('a').find((link) => {
      return link.text() === 'Serhii Chernenko'
    })

    expect(nameLink?.attributes('href')).toBe('https://serhiichernenko.com')
    expect(nameLink?.attributes('target')).toBe('_blank')

    wrapper.unmount()
  })

  it('links the profiles of the author under the name', async () => {
    const wrapper = await mountSuspended(LandingFooter)
    const links = wrapper
      .get('[data-testid="landing-footer-author-socials"]')
      .findAll('a')

    expect(links.map(link => link.attributes('href'))).toEqual([
      'https://serhiichernenko.com',
      'https://github.com/serhii-chernenko',
      'https://www.linkedin.com/in/serhiichernenko/',
      'https://x.com/serhiichernenko',
      'https://www.instagram.com/serhiichernenko.ua/',
      'https://www.youtube.com/@serhii.chernenko',
    ])

    for (const link of links) {
      expect(link.attributes('aria-label')).toContain('Serhii Chernenko')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
      expect(link.classes()).toContain('pointer-coarse:min-h-12')
    }

    wrapper.unmount()
  })

  it('shows the GitHub stars', async () => {
    const wrapper = await mountSuspended(LandingFooter)

    expect(wrapper.text()).toContain('stars on GitHub')

    wrapper.unmount()
  })
})
