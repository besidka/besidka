import { computed, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import type { OrganizationSummary } from '#shared/types/organizations.d'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SidebarAuthCta from '../../../../app/components/Sidebar/AuthCta.vue'

mockNuxtImport('useAuth', () => {
  return () => ({
    loggedIn: ref(true),
    signOut: vi.fn(),
  })
})

const spaces = ref<OrganizationSummary[]>([])
const organization = ref<OrganizationSummary | null>(null)

mockNuxtImport('useSpace', () => {
  return () => ({
    spaces,
    organization,
    hasSpaces: computed(() => spaces.value.length > 0),
    spaceName: computed(() => organization.value?.name ?? 'Personal'),
  })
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

const submenuStub = {
  template: `<div>
    <slot name="trigger" /><slot /><slot name="footer" />
  </div>`,
}

async function mountCta() {
  return await mountSuspended(SidebarAuthCta, {
    global: {
      stubs: {
        LazySidebarSubmenu: submenuStub,
        SidebarSubmenu: submenuStub,
        SidebarThemeSwitcher: true,
      },
    },
  })
}

function getRows(wrapper: Awaited<ReturnType<typeof mountCta>>) {
  return wrapper.findAll('a[to], button:not(summary)').map((row) => {
    return [row.text(), row.attributes('to') ?? null]
  })
}

describe('sidebar auth cta', () => {
  beforeEach(() => {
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

  it('names every page of the profile, then the switches', async () => {
    const wrapper = await mountCta()

    await flushPromises()

    expect(getRows(wrapper)).toEqual([
      ['Preferences', '/profile/preferences'],
      ['Security', '/profile/security'],
      ['API keys', '/profile/keys'],
      ['Memory', '/profile/memory'],
      ['Storage', '/profile/storage'],
      ['Connected apps', '/profile/connected-apps'],
      ['Labs', '/profile/labs'],
      ['Push', null],
      ['Sign out', null],
    ])
    expect(wrapper.find('sidebar-theme-switcher-stub').exists()).toBe(true)
  })

  it.each(['owner', 'admin'] as const)(
    'shows the space first and the organization before Labs to an %s',
    async (role) => {
      spaces.value = [buildSpace('1', role)]

      const wrapper = await mountCta()

      await flushPromises()

      const rows = getRows(wrapper)

      expect(rows[0]).toEqual(['SpacePersonal', null])
      expect(rows.slice(6, 9)).toEqual([
        ['Connected apps', '/profile/connected-apps'],
        ['Organization', '/organizations/team-1'],
        ['Labs', '/profile/labs'],
      ])
    },
  )

  it('shows a plain member the space but no organization', async () => {
    spaces.value = [buildSpace('1', 'member')]
    organization.value = spaces.value[0]!

    const wrapper = await mountCta()

    expect(wrapper.get('[data-testid="sidebar-space"]').text())
      .toContain('Team 1')
    expect(wrapper.find('[data-testid="sidebar-organization"]').exists())
      .toBe(false)
  })

  it('opens the only managed organization from a space of another one',
    async () => {
      spaces.value = [buildSpace('1', 'member'), buildSpace('2')]
      organization.value = spaces.value[0]!

      const wrapper = await mountCta()

      expect(
        wrapper.get('[data-testid="sidebar-organization"]').attributes('to'),
      ).toBe('/organizations/team-2')
    })

  it('with several managed organizations opens the current one or the list',
    async () => {
      spaces.value = [buildSpace('1'), buildSpace('2', 'admin')]

      const wrapper = await mountCta()
      const link = wrapper.get('[data-testid="sidebar-organization"]')

      expect(link.attributes('to')).toBe('/profile/organizations')
      expect(link.text()).toBe('Organizations')

      organization.value = spaces.value[1]!
      await flushPromises()

      const current = wrapper.get('[data-testid="sidebar-organization"]')

      expect(current.attributes('to')).toBe('/organizations/team-2')
      expect(current.text()).toBe('Organization')
    })
})
