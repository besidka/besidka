import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import {
  announceInvitation,
  postOrganization,
  useOrganizationChange,
  useOrganizationExit,
} from '../../../app/composables/organizations'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  navigateTo: vi.fn(),
  reload: vi.fn(),
  refreshFeatures: vi.fn(),
  errorMessage: vi.fn(),
  successMessage: vi.fn(),
  warningMessage: vi.fn(),
  hasOrganizations: true,
}))
const spaceId = ref<string | null>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('reloadNuxtApp', () => mocks.reload)
mockNuxtImport('useSpace', () => () => ({ spaceId }))
mockNuxtImport('useErrorMessage', () => mocks.errorMessage)
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)
mockNuxtImport('useWarningMessage', () => mocks.warningMessage)
mockNuxtImport('useFeatures', () => () => ({
  features: ref(null),
  refreshFeatures: mocks.refreshFeatures,
}))
mockNuxtImport('useHasOrganizations', () => () => {
  return ref(mocks.hasOrganizations)
})

describe('organization composables', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.hasOrganizations = true
    spaceId.value = null
  })

  it('posts to the endpoint of the organization plugin', async () => {
    mocks.fetch.mockResolvedValueOnce({ ok: true })

    await expect(postOrganization('leave', { organizationId: '1' }))
      .resolves.toEqual({ ok: true })
    expect(mocks.fetch).toHaveBeenCalledWith('/api/auth/organization/leave', {
      method: 'POST',
      body: { organizationId: '1' },
    })
  })

  it('shows the error of the server and reports the failure', async () => {
    const { isPending, run } = useOrganizationChange()

    await expect(run(async () => {
      expect(isPending.value).toBe(true)
      throw Object.assign(new Error('x'), {
        data: { message: 'You cannot leave', code: 'NOPE' },
      })
    }, 'It failed')).resolves.toBe(false)

    expect(mocks.errorMessage.mock.calls[0]?.[0]).toBe('You cannot leave')
    expect(isPending.value).toBe(false)
    await expect(run(async () => 1, 'It failed')).resolves.toBe(true)
  })

  it('asks the sender to pass the link on when no email went out', () => {
    const invitation = {
      id: '1',
      email: 'a@example.com',
      role: 'member' as const,
      expiresAt: '2026-12-26T00:00:00.000Z',
    }

    announceInvitation({ ...invitation, isEmailSent: true })
    expect(mocks.successMessage).toHaveBeenCalledOnce()
    expect(mocks.warningMessage).not.toHaveBeenCalled()

    announceInvitation({ ...invitation, isEmailSent: false })
    expect(mocks.warningMessage.mock.calls[0]?.[1]).toContain('Copy its link')
  })

  it.each([
    [true, '/profile/organizations'],
    [false, '/chats/new'],
  ])('with organizations left: %s, goes to %s', async (hasSome, path) => {
    mocks.hasOrganizations = hasSome
    await useOrganizationExit()('1')

    expect(mocks.refreshFeatures).toHaveBeenCalledOnce()
    expect(mocks.navigateTo).toHaveBeenCalledWith(path)
    expect(mocks.reload).not.toHaveBeenCalled()
  })

  it('loads the page again after leaving the current space', async () => {
    spaceId.value = '1'
    await useOrganizationExit()('1')

    expect(spaceId.value).toBeNull()
    expect(mocks.navigateTo).not.toHaveBeenCalled()
    expect(mocks.reload).toHaveBeenCalledWith({
      path: '/profile/organizations',
      force: true,
    })
  })
})
