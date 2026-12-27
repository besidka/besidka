import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it, vi } from 'vitest'
import AdminLayout from '../../../app/layouts/admin.vue'
import { withRouteDefaults } from '../../setup/helpers/mock-route'

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({ path: '/admin/organizations' })
})

it('shows the label of the open admin tab only', async () => {
  const wrapper = await mountSuspended(AdminLayout, {
    global: { stubs: { NuxtPage: true, SidebarThemeSwitcher: true } },
  })
  const tabs = wrapper.findAll('nav[aria-label="Admin sections"] a')
  const shown = tabs.filter(tab => !tab.find('span.sr-only').exists())

  expect(tabs).toHaveLength(9)
  expect(shown.map(tab => tab.text())).toEqual(['Organizations'])
  expect(shown[0]?.classes()).toContain('tab-active')
})

it('scrolls the row to the open tab', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('tab-active')
        ? new DOMRect(500, 0, 100, 48)
        : new DOMRect(0, 0, 300, 56)
    })

  const wrapper = await mountSuspended(AdminLayout, {
    global: { stubs: { NuxtPage: true, SidebarThemeSwitcher: true } },
  })
  const row = wrapper.get('nav[aria-label="Admin sections"]')

  expect(row.element.scrollLeft).toBe(400)
  vi.restoreAllMocks()
})
