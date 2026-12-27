import type {
  ReceivedOrganizationInvitation,
} from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import InvitationPage from '../../../../../app/pages/organizations/invitations/[id].vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  post: vi.fn(),
  navigateTo: vi.fn(),
  signOut: vi.fn(),
  refreshFeatures: vi.fn(),
  saveSpace: vi.fn(),
}))

mockNuxtImport('useFetch', () => mocks.fetch)
mockNuxtImport('postOrganization', () => mocks.post)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useAuth', () => () => ({
  user: ref({ email: 'guest@example.com' }),
  loggedIn: ref(true),
  signOut: mocks.signOut,
  fetchSession: vi.fn(),
}))
mockNuxtImport('useFeatures', () => () => ({
  features: ref({ hasOrganizations: true }),
  refreshFeatures: mocks.refreshFeatures,
}))

mockNuxtImport('useSpace', () => () => ({ saveSpace: mocks.saveSpace }))

const invitation: ReceivedOrganizationInvitation = {
  id: '7',
  organizationId: '1',
  organizationName: 'Acme',
  logoUrl: null,
  role: 'admin',
  inviterName: 'Olivia Marsh',
  inviterEmail: 'olivia@example.com',
  expiresAt: '2026-12-26T00:00:00.000Z',
}

async function mountPage(
  data: ReceivedOrganizationInvitation | null,
  status = 404,
) {
  mocks.fetch.mockReturnValue({
    data: ref(data),
    error: ref(data ? null : { status }),
    refresh: mocks.refresh,
  })

  return await mountSuspended(InvitationPage, {
    route: '/organizations/invitations/7',
  })
}

describe('organization invitation page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.post.mockResolvedValue({})
  })

  it('names the sender and what the organization sees first', async () => {
    const wrapper = await mountPage(invitation)
    const text = wrapper.text().replace(/\s+/g, ' ')

    expect(text).toContain('Join Acme')
    expect(text).toContain('Olivia Marsh (olivia@example.com) invited you')
    expect(text).toContain('an admin')
    expect(text).toContain('Signed in as guest@example.com')
    expect(wrapper.find('[data-testid="organization-visibility"]').text())
      .toContain('They do not see')
    expect(mocks.post).not.toHaveBeenCalled()
  })

  it.each([
    ['accept', 'accept-invitation', '/profile/organizations'],
    ['decline', 'reject-invitation', '/chats/new'],
  ])('answers with %s', async (button, action, path) => {
    const wrapper = await mountPage(invitation)

    await wrapper
      .find(`[data-testid="organization-invitation-${button}"]`)
      .trigger('click')
    await flushPromises()

    expect(mocks.post).toHaveBeenCalledWith(action, { invitationId: '7' })
    expect(mocks.navigateTo).toHaveBeenCalledWith(path)
    expect(mocks.saveSpace)
      .toHaveBeenCalledTimes(button === 'accept' ? 1 : 0)
  })

  it('offers a retry when the server did not answer', async () => {
    const wrapper = await mountPage(null, 500)

    expect(wrapper.text()).not.toContain('This invitation is not available')
    await wrapper.find('[data-testid="organization-load-error"] button')
      .trigger('click')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('comes back to the invitation after another sign-in', async () => {
    const wrapper = await mountPage(null)

    expect(wrapper.text()).toContain('This invitation is not available')
    await wrapper.find('[data-testid="organization-invitation-switch"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.signOut).toHaveBeenCalledOnce()
    expect(mocks.navigateTo).toHaveBeenCalledWith({
      path: '/signin',
      query: { next: '/organizations/invitations/7' },
    })
  })
})
