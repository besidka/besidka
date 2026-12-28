import type { OrganizationDetail } from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import OrganizationPage from '../../../../app/pages/organizations/[slug].vue'
import { flushPromises } from '@vue/test-utils'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  navigateTo: vi.fn(),
  refreshFeatures: vi.fn(),
  path: '/organizations/acme',
}))

mockNuxtImport('useFetch', () => mocks.fetch)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useRoute', () => () => ({
  path: mocks.path,
  params: { slug: 'acme' },
  query: {},
  meta: {},
  matched: [],
}))

mockNuxtImport('useFeatures', () => () => ({
  features: ref(null),
  refreshFeatures: mocks.refreshFeatures,
}))

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  isSuspended: false,
  seats: null,
  telemetryHost: null,
}

const PageStub = {
  name: 'NuxtPage',
  props: ['organization'],
  emits: ['changed'],
  template: '<div data-testid="page" />',
}

async function mountPage(overrides: Partial<OrganizationDetail> = {}) {
  mocks.fetch.mockReturnValue({
    data: ref({ ...organization, ...overrides }),
    error: ref(null),
    refresh: mocks.refresh,
  })

  return await mountSuspended(OrganizationPage, {
    global: { stubs: { NuxtPage: PageStub } },
  })
}

function readTabs(wrapper: Awaited<ReturnType<typeof mountPage>>) {
  return wrapper.findAll('[data-testid^="organization-tab-"]')
    .map(tab => tab.text())
}

describe('organization page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.path = '/organizations/acme'
  })

  it('shows every section to an owner', async () => {
    const wrapper = await mountPage()

    expect(readTabs(wrapper)).toEqual([
      'Members',
      'Invitations',
      'Keys',
      'Features',
      'Connectors',
      'Usage',
      'Settings',
    ])
    expect(wrapper.find('[data-testid="organization-ways-out"]').exists())
      .toBe(false)
  })

  it('keeps only the ways out while it is suspended', async () => {
    const suspended = { canUse: false, isSuspended: true }
    const owner = await mountPage(suspended)
    const ownerText = owner.get('[data-testid="organization-ways-out"]').text()

    expect(readTabs(owner)).toEqual(['Members', 'Settings'])
    expect(ownerText).toContain('This organization is suspended')
    expect(ownerText).toContain('delete it if you own it')
    expect(ownerText).not.toContain('your account')

    const member = await mountPage({ ...suspended, role: 'member' })

    expect(member.get('[data-testid="organization-ways-out"]').text())
      .toContain('You can still leave it.')
  })

  it('shows a member no sections, also by address', async () => {
    mocks.path = '/organizations/acme/settings'

    const wrapper = await mountPage({ role: 'member' })

    expect(readTabs(wrapper)).toEqual([])
    expect(mocks.navigateTo)
      .toHaveBeenCalledWith('/organizations/acme', { replace: true })
  })

  it('keeps members and settings for an owner without the feature',
    async () => {
      const wrapper = await mountPage({ canUse: false })

      expect(readTabs(wrapper)).toEqual(['Members', 'Settings'])
      expect(wrapper.find('[data-testid="organization-ways-out"]').text())
        .toContain('hand this one over')
    },
  )

  it('asks an admin without two-factor to turn it on first', async () => {
    const wrapper = await mountPage({ role: 'admin', isTwoFactorMissing: true })

    expect(readTabs(wrapper)).toEqual([])
    expect(wrapper.find('[data-testid="organization-two-factor"] a')
      .attributes('href')).toBe('/profile/security')
  })

  it('loads again after a change, or moves to the new address', async () => {
    const wrapper = await mountPage()
    const page = wrapper.findComponent(PageStub)

    page.vm.$emit('changed')
    expect(mocks.refresh).toHaveBeenCalledOnce()

    expect(mocks.refreshFeatures).toHaveBeenCalledOnce()

    page.vm.$emit('changed', 'acme-2')
    await flushPromises()
    expect(mocks.navigateTo).toHaveBeenCalledWith(
      '/organizations/acme-2/settings',
      { replace: true },
    )
  })
})
