import type { AdminUserGrant } from '#shared/types/admin-users.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Access from '../../../../../app/components/Admin/User/Access.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  stepUp: vi.fn((change: () => unknown) => change()),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => mocks.stepUp)

const BLOCK: AdminUserGrant = {
  id: 31,
  flag: 'free-access',
  effect: 'deny',
  variant: null,
  expiresAt: null,
  isExpired: false,
  reason: null,
}

async function mountAccess(grants: AdminUserGrant[]) {
  const wrapper = await mountSuspended(Access, {
    props: {
      userId: 12,
      isEnvAdmin: false,
      access: { roles: [], grants, optIns: [] },
    },
  })
  const toggle = wrapper.find<HTMLInputElement>(
    '[data-testid="admin-user-free-access"]',
  )

  return { wrapper, toggle }
}

describe('AdminUserAccess', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({})
  })

  it('takes free access away from the account', async () => {
    const { toggle, wrapper } = await mountAccess([])

    expect(toggle.element.checked).toBe(true)

    await toggle.setValue(false)
    await flushPromises()

    expect(mocks.stepUp).toHaveBeenCalledOnce()
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/features/free-access/grants',
      { method: 'POST', body: { userId: 12, effect: 'deny' } },
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('gives it back by taking the grant away', async () => {
    const { toggle, wrapper } = await mountAccess([BLOCK])

    expect(toggle.element.checked).toBe(false)
    expect(wrapper.text()).toContain('the site pays for nothing here')

    await toggle.setValue(true)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/admin/features/grants/31/revoke',
      { method: 'POST' },
    )
  })

  it.each<Partial<AdminUserGrant>>([
    { effect: 'allow' }, { isExpired: true }, { flag: 'other' },
  ])('is on with another grant: %j', async (grant) => {
    const { toggle } = await mountAccess([{ ...BLOCK, ...grant }])

    expect(toggle.element.checked).toBe(true)
  })

  it('stays as it was when the change fails', async () => {
    mocks.fetch.mockRejectedValue(new Error('down'))

    const { toggle, wrapper } = await mountAccess([])

    await toggle.setValue(false)
    await flushPromises()

    expect(toggle.element.checked).toBe(true)
    expect(mocks.error).toHaveBeenCalledOnce()
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
})
