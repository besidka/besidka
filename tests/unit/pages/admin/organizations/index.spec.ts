import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import OrganizationsPage from '../../../../../app/pages/admin/organizations/index.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  navigateTo: vi.fn(),
  sidePanel: null as null | {
    viewKey: { value: string | null }
    open: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
  },
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useSidePanel', () => () => mocks.sidePanel)
mockNuxtImport('useFeatures', () => () => ({
  features: ref({ isAdmin: true }),
  refreshFeatures: vi.fn(),
}))

function buildOrganization(id: number, overrides = {}) {
  return {
    id,
    name: `Team ${id}`,
    slug: `team-${id}`,
    createdDay: '2026-12-01',
    isSuspended: false,
    seats: 10,
    members: 3,
    owners: [{ id: 5, name: 'Owner', email: 'owner@example.test' }],
    ownersTotal: 1,
    ...overrides,
  }
}

function mockList(organizations: unknown[], overrides = {}) {
  mocks.lazyFetch.mockImplementation((url: string) => {
    return {
      data: ref(url === '/api/v1/admin/organizations'
        ? {
          page: 1,
          pageSize: 25,
          pageCount: 1,
          total: organizations.length,
          organizations,
          ...overrides,
        }
        : { mode: 'chosen', canOpenToEveryone: true, people: [] }),
      status: ref('success'),
      error: ref(null),
      refresh: vi.fn(),
    }
  })
}

async function mountPage(query: Record<string, string> = {}) {
  return await mountSuspended(OrganizationsPage, {
    route: { path: '/admin/organizations', query },
    global: { stubs: { NuxtLink: false } },
  })
}

describe('admin organizations page', () => {
  beforeEach(() => {
    vi.clearAllMocks()

    const viewKey = shallowRef<string | null>(null)

    mocks.sidePanel = {
      viewKey,
      open: vi.fn((view: { viewKey: string }) => {
        viewKey.value = view.viewKey
      }),
      close: vi.fn(() => {
        viewKey.value = null
      }),
    }
  })

  it('lists owner, seats and state, and links to the panel', async () => {
    mockList([
      buildOrganization(2, { isSuspended: true, ownersTotal: 3 }),
      buildOrganization(1, { owners: [], ownersTotal: 0 }),
    ], { page: 2, pageCount: 3, total: 52 })

    const wrapper = await mountPage({ page: '2', q: 'team' })
    const listQuery = mocks.lazyFetch.mock.calls.find((call) => {
      return call[0] === '/api/v1/admin/organizations'
    })?.[1]?.query
    const first = wrapper.get('[data-testid="admin-organizations-row-2"]')
    const second = wrapper.get('[data-testid="admin-organizations-row-1"]')

    expect(listQuery.value).toEqual({ page: 2, q: 'team' })
    expect(first.text()).toContain('Suspended')
    expect(first.text()).toContain('owner@example.test and 2 more')
    expect(first.text()).toContain('3 of 10')
    expect(first.get('a').attributes('href')).toContain('organization=2')
    expect(second.text()).toContain('No owner')
    expect(second.text()).not.toContain('Suspended')
    expect(wrapper.get('[data-testid="admin-organizations-range"]').text())
      .toBe('26 to 27 of 52')
  })

  it('opens the panel from the address and drops it on close', async () => {
    mockList([buildOrganization(7)])

    await mountPage({ organization: '7', q: 'team' })
    await flushPromises()

    expect(mocks.sidePanel?.open).toHaveBeenCalledWith(expect.objectContaining({
      viewKey: 'admin-organization:7',
      title: 'Organization #7',
      props: { organizationId: 7 },
    }))

    mocks.sidePanel?.close()
    await flushPromises()

    expect(mocks.navigateTo).toHaveBeenCalledWith(
      { query: { q: 'team', organization: undefined } },
      { replace: true },
    )
  })

  it('goes back from a page past the last one', async () => {
    mockList([], { page: 4, pageCount: 1 })

    await mountPage({ page: '4' })

    expect(mocks.navigateTo).toHaveBeenCalledWith(
      { query: { page: undefined } },
      { replace: true },
    )
  })

  it('says when nothing matches', async () => {
    mockList([])

    const wrapper = await mountPage({ q: 'gone' })

    expect(wrapper.get('[data-testid="admin-organizations-empty"]').text())
      .toBe('No organization matches.')
  })
})
