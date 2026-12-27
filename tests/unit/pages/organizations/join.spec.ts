import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import JoinPage from '../../../../app/pages/organizations/join.vue'

const mocks = vi.hoisted(() => ({
  useFetch: vi.fn(),
  request: vi.fn(),
  refresh: vi.fn(),
  navigateTo: vi.fn(),
  refreshFeatures: vi.fn(),
}))

mockNuxtImport('useFetch', () => mocks.useFetch)
mockNuxtImport('$fetch', () => mocks.request)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useAuth', () => () => ({
  user: ref({ email: 'ann@acme.example' }),
  loggedIn: ref(true),
  fetchSession: vi.fn(),
}))
mockNuxtImport('useFeatures', () => () => ({
  features: ref({ hasOrganizations: true }),
  refreshFeatures: mocks.refreshFeatures,
}))

const organization: JoinableOrganization = {
  organizationId: '1',
  organizationName: 'Acme',
  logoUrl: null,
  domain: 'acme.example',
  joinMode: 'approval',
  requestState: 'none',
}

const API_PATH = '/api/v1/organizations/join'

async function mountPage(
  values: Partial<JoinableOrganization> | null,
  status = 404,
) {
  mocks.useFetch.mockReturnValue({
    data: ref(values && { ...organization, ...values }),
    error: ref(values ? null : { status }),
    refresh: mocks.refresh,
  })

  return await mountSuspended(JoinPage, { route: '/organizations/join' })
}

describe('join page of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('tells what the organization sees before a person asks', async () => {
    const wrapper = await mountPage({})
    const text = wrapper.text().replace(/\s+/g, ' ')

    expect(text).toContain('Join Acme')
    expect(text).toContain('They see your name and your email address')
    expect(wrapper.find('[data-testid="organization-visibility"]').exists())
      .toBe(true)
    expect(mocks.request).not.toHaveBeenCalled()
  })

  it.each([
    ['approval', 'Ask to join', 'requested', 0],
    ['join', 'Join', 'joined', 1],
  ] as const)('sends %s', async (joinMode, label, state, navigations) => {
    mocks.request.mockResolvedValue({ state })

    const wrapper = await mountPage({ joinMode })
    const button = wrapper.find('[data-testid="organization-join-submit"]')

    expect(button.text()).toBe(label)
    await button.trigger('click')
    await flushPromises()

    expect(mocks.request).toHaveBeenCalledWith(API_PATH, {
      method: 'POST',
      body: { organizationId: '1' },
    })
    expect(mocks.navigateTo).toHaveBeenCalledTimes(navigations)
    expect(mocks.refreshFeatures).toHaveBeenCalledTimes(navigations)
  })

  it('cancels a request that waits', async () => {
    mocks.request.mockResolvedValue(null)

    const wrapper = await mountPage({ requestState: 'pending' })

    expect(wrapper.find('[data-testid="organization-join-submit"]').exists())
      .toBe(false)
    await wrapper.find('[data-testid="organization-join-cancel"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.request).toHaveBeenCalledWith(API_PATH, { method: 'DELETE' })
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('sends a declined person to the owners and admins', async () => {
    const wrapper = await mountPage({ requestState: 'declined' })

    expect(wrapper.text()).toContain('Your request was declined')
    expect(wrapper.find('[data-testid="organization-join-submit"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="organization-join-cancel"]').exists())
      .toBe(false)
  })

  it('tells apart nothing to join and a server that failed', async () => {
    const empty = await mountPage(null)

    expect(empty.text()).toContain('No organization to join')

    const failed = await mountPage(null, 500)

    expect(failed.text()).not.toContain('No organization to join')
    await failed.find('[data-testid="organization-load-error"] button')
      .trigger('click')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })
})
