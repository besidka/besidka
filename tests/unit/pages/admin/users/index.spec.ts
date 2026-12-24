import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import UsersPage from '../../../../../app/pages/admin/users/index.vue'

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

function buildUser(id: number) {
  return {
    id,
    email: `user-${id}@example.test`,
    name: `User ${id}`,
    createdDay: '2026-12-01',
    emailVerified: true,
    tier: id === 2 ? 'vip' : 'free',
    roles: [],
    isEnvAdmin: false,
  }
}

function mockFetches(list: unknown) {
  mocks.lazyFetch.mockImplementation((url: string) => {
    return {
      data: ref(url === '/api/v1/admin/users'
        ? list
        : { roles: [], envAdmins: [] }),
      status: ref('success'),
      error: ref(null),
      refresh: vi.fn(),
    }
  })
}

function toRoute(query: Record<string, string>) {
  return { path: '/admin/users', query }
}

describe('admin users page', () => {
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

  it('lists one page of accounts with links that open the panel', async () => {
    mockFetches({
      page: 2,
      pageSize: 25,
      pageCount: 3,
      total: 52,
      users: [buildUser(2), buildUser(1)],
    })
    const route = toRoute({ page: '2', q: 'user' })

    const wrapper = await mountSuspended(UsersPage, {
      route,
      global: { stubs: { NuxtLink: false } },
    })
    const listQuery = mocks.lazyFetch.mock.calls.find((call) => {
      return call[0] === '/api/v1/admin/users'
    })?.[1]?.query

    expect(listQuery.value).toEqual({ page: 2, q: 'user' })
    expect(wrapper.find('[data-testid="admin-users-row-2"]').text())
      .toContain('user-2@example.test')
    expect(wrapper.find('[data-testid="admin-users-row-2"] a')
      .attributes('href')).toContain('user=2')
    expect(wrapper.find('[data-testid="admin-users-range"]').text())
      .toBe('26 to 27 of 52')
    expect(wrapper.find('[data-testid="pagination-page-3"]')
      .attributes('href')).toContain('page=3')
  })

  it('opens the panel from a click anywhere on the row', async () => {
    mockFetches({
      page: 1,
      pageSize: 25,
      pageCount: 1,
      total: 1,
      users: [{ ...buildUser(4), emailVerified: false }],
    })
    const route = toRoute({ q: 'user' })

    const wrapper = await mountSuspended(UsersPage, { route })
    const row = wrapper.find('[data-testid="admin-users-row-4"]')

    expect(row.findAll('td')[1]?.text()).toContain('unverified')
    expect(row.findAll('td')[3]?.text()).not.toContain('unverified')

    await row.findAll('td')[2]?.trigger('click')

    expect(mocks.navigateTo).toHaveBeenCalledWith({
      query: { q: 'user', user: '4' },
    })
  })

  it('opens the user panel from the URL on load', async () => {
    mockFetches({
      page: 1,
      pageSize: 25,
      pageCount: 1,
      total: 1,
      users: [buildUser(7)],
    })
    const route = toRoute({ user: '7' })

    await mountSuspended(UsersPage, { route })
    await flushPromises()

    expect(mocks.sidePanel?.open).toHaveBeenCalledWith(expect.objectContaining({
      viewKey: 'admin-user:7',
      title: 'Account #7',
      props: { userId: 7 },
    }))
  })

  it('ignores a user param that is not an id', async () => {
    mockFetches({
      page: 1,
      pageSize: 25,
      pageCount: 1,
      total: 0,
      users: [],
    })
    const route = toRoute({ user: '7abc', q: 'nobody' })

    const wrapper = await mountSuspended(UsersPage, { route })

    await flushPromises()

    expect(mocks.sidePanel?.open).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="admin-users-empty"]').text())
      .toBe('No account matches.')
  })

  it('drops the user param when the panel closes', async () => {
    mockFetches({
      page: 1,
      pageSize: 25,
      pageCount: 1,
      total: 1,
      users: [buildUser(7)],
    })
    const route = toRoute({ user: '7', q: 'user' })

    await mountSuspended(UsersPage, { route })
    await flushPromises()

    mocks.sidePanel!.close()
    await flushPromises()

    expect(mocks.navigateTo).toHaveBeenCalledWith(
      { query: { q: 'user' } },
      { replace: true },
    )
  })

  it('moves an out of range page to the last page', async () => {
    mockFetches({
      page: 9,
      pageSize: 25,
      pageCount: 2,
      total: 30,
      users: [],
    })
    const route = toRoute({ page: '9' })

    await mountSuspended(UsersPage, { route })
    await flushPromises()

    expect(mocks.navigateTo).toHaveBeenCalledWith(
      { query: { page: '2' } },
      { replace: true },
    )
  })
})
