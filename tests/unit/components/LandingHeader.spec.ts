import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import LandingHeader from '../../../app/components/LandingHeader.vue'
import { withRouteDefaults } from '../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({
  path: '/',
}))

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({ path: mocks.path })
})

function mountHeader() {
  return mountSuspended(LandingHeader, {
    global: {
      stubs: {
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
        SidebarThemeSwitcher: true,
      },
    },
  })
}

describe('LandingHeader.vue', () => {
  beforeEach(() => {
    mocks.path = '/'
  })

  it('links the help page in the main navigation on the home page',
    async () => {
      const wrapper = await mountHeader()
      const link = wrapper.get('[data-testid="landing-header-help-link"]')

      expect(link.attributes('href')).toBe('/help')
      expect(link.text()).toBe('Help')
      expect(wrapper.text()).toContain('Features')

      wrapper.unmount()
    })

  it('keeps the help link, without the section links, on other pages',
    async () => {
      mocks.path = '/help'

      const wrapper = await mountHeader()

      expect(wrapper.find('[data-testid="landing-header-help-link"]').exists())
        .toBe(true)
      expect(wrapper.text()).not.toContain('Features')

      wrapper.unmount()
    })

  it('shows a help icon button below the md breakpoint', async () => {
    const wrapper = await mountHeader()
    const icon = wrapper.get('[data-testid="landing-header-help-icon"]')

    expect(icon.attributes('href')).toBe('/help')
    expect(icon.attributes('aria-label')).toBe('Help')

    wrapper.unmount()
  })
})
