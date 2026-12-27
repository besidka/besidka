import { computed, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProfileLayout from '../../../app/layouts/profile.vue'
import { withRouteDefaults } from '../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({
  routePath: '/profile/security',
}))

const skillsActive = ref<boolean>(false)
const hasOrganizations = ref<boolean>(false)

mockNuxtImport('useHasOrganizations', () => () => hasOrganizations)

mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => {
    const active = key === 'skills' && skillsActive.value

    return { enabled: active, active, variant: null }
  })
})

mockNuxtImport('useAuth', () => {
  return () => ({
    user: ref({
      name: 'Jane Doe',
      email: 'jane@example.com',
      image: null,
    }),
    signOut: vi.fn(),
  })
})

mockNuxtImport('useRoute', () => {
  return () => withRouteDefaults({ path: mocks.routePath })
})

async function mountLayout() {
  return await mountSuspended(ProfileLayout, {
    global: {
      stubs: {
        NuxtPage: true,
        SidebarThemeSwitcher: true,
      },
    },
  })
}

describe('profile layout', () => {
  beforeEach(() => {
    skillsActive.value = false
    hasOrganizations.value = false
  })

  it('lists Security, API Keys, Memory, Preferences, Storage, Connected apps and Labs tabs in that order', async () => {
    mocks.routePath = '/profile/security'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs.map(tab => tab.text())).toEqual([
      'Security',
      'API Keys',
      'Memory',
      'Preferences',
      'Storage',
      'Connected apps',
      'Labs',
    ])
    expect(tabs.map(tab => tab.attributes('href'))).toEqual([
      '/profile/security',
      '/profile/keys',
      '/profile/memory',
      '/profile/preferences',
      '/profile/storage',
      '/profile/connected-apps',
      '/profile/labs',
    ])
  })

  it('shows Organizations to people who have them, on one row', async () => {
    mocks.routePath = '/profile/organizations/new'
    hasOrganizations.value = true

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')
    const hidden = tabs.filter(tab => tab.find('span.sr-only').exists())

    expect(tabs[6]?.text()).toBe('Organizations')
    expect(tabs[6]?.classes()).toContain('tab-active')
    expect(hidden.map(tab => tab.text())).toEqual([
      'Security',
      'API Keys',
      'Memory',
      'Preferences',
      'Storage',
      'Connected apps',
      'Labs',
    ])
  })

  it('uses the same scrolling row as the admin tabs', async () => {
    mocks.routePath = '/profile/security'

    const wrapper = await mountLayout()
    const nav = wrapper.get('nav[aria-label="Account sections"]')

    expect(nav.find('[data-testid="scroll-tabs-row"]').exists()).toBe(true)
  })

  it('has no Skills tab, with or without the skills flag', async () => {
    mocks.routePath = '/profile/security'

    for (const isActive of [false, true]) {
      skillsActive.value = isActive

      const wrapper = await mountLayout()
      const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

      expect(tabs.map(tab => tab.text())).not.toContain('Skills')
      expect(tabs.map(tab => tab.attributes('href')))
        .not.toContain('/chats/skills')
    }
  })

  it('highlights the Security tab when visiting /profile/security', async () => {
    mocks.routePath = '/profile/security'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[0]?.classes()).toContain('tab-active')
    expect(tabs[1]?.classes()).not.toContain('tab-active')
  })

  it('highlights the API Keys tab when visiting /profile/keys', async () => {
    mocks.routePath = '/profile/keys'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[0]?.classes()).not.toContain('tab-active')
    expect(tabs[1]?.classes()).toContain('tab-active')
  })

  it('highlights the Memory tab when visiting /profile/memory', async () => {
    mocks.routePath = '/profile/memory'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[0]?.classes()).not.toContain('tab-active')
    expect(tabs[1]?.classes()).not.toContain('tab-active')
    expect(tabs[2]?.classes()).toContain('tab-active')
  })

  it('highlights the Preferences tab when visiting /profile/preferences', async () => {
    mocks.routePath = '/profile/preferences'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[0]?.classes()).not.toContain('tab-active')
    expect(tabs[2]?.classes()).not.toContain('tab-active')
    expect(tabs[3]?.classes()).toContain('tab-active')
    expect(tabs[3]?.find('.iconify').classes())
      .toContain('i-lucide:sliders-horizontal')
  })

  it('highlights the Storage tab with its icon when visiting /profile/storage', async () => {
    mocks.routePath = '/profile/storage'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[3]?.classes()).not.toContain('tab-active')
    expect(tabs[4]?.classes()).toContain('tab-active')
    expect(tabs[4]?.find('.iconify').classes())
      .toContain('i-lucide:hard-drive')
  })

  it.each([
    '/profile/email',
    '/profile/password',
  ])('highlights the Security tab when visiting %s', async (path) => {
    mocks.routePath = path

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    expect(tabs[0]?.classes()).toContain('tab-active')
    expect(tabs[1]?.classes()).not.toContain('tab-active')
  })

  it('does not highlight any tab on an unrelated route', async () => {
    mocks.routePath = '/profile/unknown'

    const wrapper = await mountLayout()
    const tabs = wrapper.findAll('nav[aria-label="Account sections"] a')

    for (const tab of tabs) {
      expect(tab.classes()).not.toContain('tab-active')
    }
  })
})
