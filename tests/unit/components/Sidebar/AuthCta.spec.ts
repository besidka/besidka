import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { OrganizationSummary } from '#shared/types/organizations.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SidebarAuthCta from '../../../../app/components/Sidebar/AuthCta.vue'

const CHAT_SLUG = '01ARZ3NDEKTSV4RRFFQ69G5FAV'

const mocks = vi.hoisted(() => ({
  routePath: '/chats/new',
  routeParams: {} as Record<string, string>,
}))

mockNuxtImport('useAuth', () => {
  return () => ({
    loggedIn: ref(true),
    signOut: vi.fn(),
  })
})

const spaces = ref<OrganizationSummary[]>([])
const organization = ref<OrganizationSummary | null>(null)

mockNuxtImport('useSpace', () => {
  return () => ({ spaces, organization })
})

mockNuxtImport('useRoute', () => {
  return () => ({ path: mocks.routePath, params: mocks.routeParams })
})

mockNuxtImport('usePushToggle', () => {
  return () => ({
    isSupported: ref(true),
    isStateKnown: ref(true),
    isEnabled: ref(false),
    isBlocked: ref(false),
    pending: ref(false),
    toggle: vi.fn(),
  })
})

function buildSpace(
  id: string,
  role: OrganizationSummary['role'] = 'owner',
): OrganizationSummary {
  return {
    id,
    name: `Team ${id}`,
    slug: `team-${id}`,
    logoUrl: null,
    role,
    isSuspended: false,
  }
}

function setRoute(path: string, params: Record<string, string> = {}) {
  mocks.routePath = path
  mocks.routeParams = params
}

async function mountCta() {
  return await mountSuspended(SidebarAuthCta, {
    global: {
      stubs: {
        LazySidebarSubmenu: {
          template: '<div><slot name="trigger" /><slot /></div>',
        },
        SidebarThemeSwitcher: true,
      },
    },
  })
}

describe('sidebar auth cta', () => {
  beforeEach(() => {
    setRoute('/chats/new')
    spaces.value = []
    organization.value = null
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
      return {
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      } as unknown as MediaQueryList
    })
  })

  it('puts preferences right after the theme switcher in the user menu',
    async () => {
      const wrapper = await mountCta()

      await flushPromises()

      const actions = Array.from(
        wrapper.element.querySelectorAll(
          'button[aria-label], sidebar-theme-switcher-stub, a[to]',
        ),
      ).map((element) => {
        return element.getAttribute('to')
          ?? element.getAttribute('aria-label')
          ?? element.tagName.toLowerCase()
      })

      expect(actions).toEqual([
        'Sign out',
        'sidebar-theme-switcher-stub',
        '/profile/preferences',
        '/profile/security',
        '/profile/keys',
        'Enable push notifications',
      ])
    })

  it('links the profile shortcuts to preferences, security and API keys', async () => {
    const wrapper = await mountCta()
    const preferences = wrapper.find('a[to="/profile/preferences"]')
    const security = wrapper.find('a[to="/profile/security"]')
    const keys = wrapper.find('a[to="/profile/keys"]')

    expect(preferences.attributes('aria-label')).toBe('Preferences')
    expect(preferences.find('.iconify').classes())
      .toContain('i-lucide:sliders-horizontal')
    expect(security.attributes('aria-label')).toBe('Security')
    expect(security.find('.iconify').classes())
      .toContain('i-lucide:shield-check')
    expect(keys.attributes('aria-label')).toBe('API keys')
    expect(keys.find('.iconify').classes())
      .toContain('i-lucide:key-round')
  })

  it('shows the organization right before push notifications', async () => {
    spaces.value = [buildSpace('1')]

    const wrapper = await mountCta()

    await flushPromises()

    const labels = Array.from(
      wrapper.element.querySelectorAll('[aria-label]'),
    ).map(element => element.getAttribute('aria-label'))

    expect(labels.slice(-3)).toEqual([
      'API keys',
      'Organization: Team 1',
      'Enable push notifications',
    ])
    expect(
      wrapper.get('[data-testid="sidebar-organization"]').attributes('to'),
    ).toBe('/organizations/team-1')
  })

  it('hides the organization from people who own none', async () => {
    spaces.value = [buildSpace('1', 'admin'), buildSpace('2', 'member')]
    organization.value = spaces.value[0]!

    const wrapper = await mountCta()

    expect(wrapper.find('[data-testid="sidebar-organization"]').exists())
      .toBe(false)
  })

  it('opens the only owned organization from a space of another one',
    async () => {
      spaces.value = [buildSpace('1', 'member'), buildSpace('2')]
      organization.value = spaces.value[0]!

      const wrapper = await mountCta()

      expect(
        wrapper.get('[data-testid="sidebar-organization"]').attributes('to'),
      ).toBe('/organizations/team-2')
    })

  it('with several owned organizations opens the current one or the list',
    async () => {
      spaces.value = [buildSpace('1'), buildSpace('2')]

      const wrapper = await mountCta()
      const link = wrapper.get('[data-testid="sidebar-organization"]')

      expect(link.attributes('to')).toBe('/profile/organizations')
      expect(link.attributes('aria-label')).toBe('Organizations')

      organization.value = spaces.value[1]!
      await flushPromises()

      const current = wrapper.get('[data-testid="sidebar-organization"]')

      expect(current.attributes('to')).toBe('/organizations/team-2')
      expect(current.attributes('aria-label')).toBe('Organization: Team 2')
    })

  it('keeps pin sidebar and cookie settings out of the user menu everywhere',
    async () => {
      const paths = [
        `/chats/${CHAT_SLUG}`,
        '/shared/share-slug',
        '/chats/new',
        '/profile/keys',
        '/chats/history',
      ]

      for (const path of paths) {
        setRoute(path, { slug: CHAT_SLUG })

        const wrapper = await mountCta()

        await flushPromises()

        const labels = Array.from(
          wrapper.element.querySelectorAll('[aria-label]'),
        ).map((element) => {
          return element.getAttribute('aria-label')
        })

        expect(labels, path).not.toContain('Pin sidebar')
        expect(labels, path).not.toContain('Unpin sidebar')
        expect(labels, path).not.toContain('Cookie settings')
      }
    })
})
