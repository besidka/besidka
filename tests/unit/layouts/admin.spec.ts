import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { expect, it } from 'vitest'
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
