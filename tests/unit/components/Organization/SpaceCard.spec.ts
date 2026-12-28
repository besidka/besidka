import type {
  OrganizationDetail,
  OrganizationSpacePayload,
} from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import SpaceCard from '../../../../app/components/Organization/SpaceCard.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
  successMessage: vi.fn(),
  errorMessage: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('withAdminStepUp', () => (action: () => unknown) => action())

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  seats: { total: 10, members: 3, openInvitations: 0, left: 7 },
  telemetryHost: null,
}

const payload: OrganizationSpacePayload = {
  totals: { chats: 1_200, projects: 3, files: 1, filesBytes: 2_048 },
  formerMembers: [{
    userId: '9',
    name: 'Bob',
    email: 'bob@example.com',
    chats: 1,
    projects: 0,
    files: 2,
  }],
}

const CountdownStub = {
  props: ['text'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountCard(data: OrganizationSpacePayload | null) {
  mocks.lazyFetch.mockReturnValue({
    data: ref(data),
    status: ref(data ? 'success' : 'error'),
    error: ref(data ? null : new Error('x')),
    refresh: mocks.refresh,
  })

  return await mountSuspended(SpaceCard, {
    props: { organization },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

describe('OrganizationSpaceCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows totals and what former members left', async () => {
    const wrapper = await mountCard(payload)
    const totals = wrapper.find('[data-testid="organization-totals"]').text()

    expect(totals).toContain('1,200')
    expect(wrapper.find('[data-testid="organization-former-member-9"]').text())
      .toContain('1 chat, 0 projects, 2 files')
  })

  it('hides the list when nobody left anything', async () => {
    const wrapper = await mountCard({ ...payload, formerMembers: [] })

    expect(wrapper.find('[data-testid="organization-former-members"]').exists())
      .toBe(false)
  })

  it('deletes until nothing is left', async () => {
    mocks.fetch
      .mockResolvedValueOnce({ hasMore: true })
      .mockResolvedValueOnce({ hasMore: false })

    const wrapper = await mountCard(payload)

    await wrapper.find('[data-testid="organization-former-delete-9"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.fetch.mock.calls).toEqual([
      ['/api/v1/organizations/acme/space/former-members/9', {
        method: 'DELETE',
      }],
      ['/api/v1/organizations/acme/space/former-members/9', {
        method: 'DELETE',
      }],
    ])
    expect(mocks.successMessage).toHaveBeenCalledOnce()
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('reports a failed deletion and reads the list again', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('offline'))

    const wrapper = await mountCard(payload)

    await wrapper.find('[data-testid="organization-former-delete-9"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.successMessage).not.toHaveBeenCalled()
    expect(mocks.errorMessage).toHaveBeenCalledOnce()
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('offers a retry when the totals did not load', async () => {
    const wrapper = await mountCard(null)

    await wrapper.find('[data-testid="organization-load-error"] button')
      .trigger('click')

    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})
