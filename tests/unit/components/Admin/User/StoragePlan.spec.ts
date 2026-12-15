import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUserStorage } from '#shared/types/admin-users.d'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import StoragePlan from '../../../../../app/components/Admin/User/StoragePlan.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)

const MEBIBYTE = 1024 * 1024

function buildStorage(
  overrides: Partial<AdminUserStorage> = {},
): AdminUserStorage {
  return {
    hasRow: true,
    plan: { ...STORAGE_PLAN_PRESETS.free },
    imageTransformUsedTotal: 0,
    hardMaxStorageBytes: 1024 * MEBIBYTE,
    usedBytes: 5 * MEBIBYTE,
    breakdown: { categories: [], totalBytes: 5 * MEBIBYTE },
    updatedAt: 1_790_000_000,
    ...overrides,
  } as AdminUserStorage
}

async function mountPlan(storage = buildStorage()) {
  return await mountSuspended(StoragePlan, {
    props: { userId: 12, storage },
  })
}

describe('AdminUserStoragePlan', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fills the form from the VIP preset and saves the whole plan', async () => {
    mocks.fetch.mockResolvedValue({ changed: true, filesUpdated: 3 })

    const wrapper = await mountPlan()

    await wrapper.find('[data-testid="admin-user-storage-preset-vip"]')
      .trigger('click')

    expect((wrapper.find('[data-testid="admin-user-storage-mb"]')
      .element as HTMLInputElement).value).toBe('200')
    const retention = wrapper.find(
      '[data-testid="admin-user-storage-retention"]',
    )

    expect(retention.attributes('disabled')).toBeDefined()
    expect((retention.element as HTMLInputElement).value).toBe('Never')

    await wrapper.find('[data-testid="admin-user-storage-form"]')
      .trigger('submit')

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/users/12/storage-plan',
      {
        method: 'PUT',
        body: { ...STORAGE_PLAN_PRESETS.vip, expectedUpdatedAt: 1_790_000_000 },
      },
    )
    expect(mocks.success).toHaveBeenCalledWith('Plan saved')
    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('keeps Save off until something changes', async () => {
    const wrapper = await mountPlan()

    expect(wrapper.find('[data-testid="admin-user-storage-save"]')
      .classes()).toContain('btn-disabled')
  })

  it('warns when the allowance drops below the use', async () => {
    const wrapper = await mountPlan(buildStorage({
      usedBytes: 50 * MEBIBYTE,
      plan: { ...STORAGE_PLAN_PRESETS.vip },
    }))

    await wrapper.find('[data-testid="admin-user-storage-preset-free"]')
      .trigger('click')

    const notes = wrapper.find('[data-testid="admin-user-storage-notes"]')
      .text()

    expect(notes).toContain('cannot add files')
    expect(notes).toContain('keep their current expiry')
  })

  it('refuses an allowance above the hard cap', async () => {
    const wrapper = await mountPlan()

    await wrapper.find('[data-testid="admin-user-storage-mb"]')
      .setValue('2048')

    expect(wrapper.text()).toContain('Enter 0 to 1024 MB')
    expect(wrapper.find('[data-testid="admin-user-storage-save"]')
      .classes()).toContain('btn-disabled')
  })

  it('reloads the plan when it changed elsewhere', async () => {
    mocks.fetch.mockRejectedValue(Object.assign(new Error('stale'), {
      data: { message: 'This plan changed since you opened the page' },
      status: 409,
      statusCode: 409,
    }))

    const wrapper = await mountPlan()

    await wrapper.find('[data-testid="admin-user-storage-preset-vip"]')
      .trigger('click')
    await wrapper.find('[data-testid="admin-user-storage-form"]')
      .trigger('submit')
    await vi.waitFor(() => {
      expect(mocks.error).toHaveBeenCalled()
    })

    expect(wrapper.emitted('saved')).toHaveLength(1)
  })

  it('lets a plan set above the cap by hand keep its size', async () => {
    const wrapper = await mountPlan(buildStorage({
      plan: {
        ...STORAGE_PLAN_PRESETS.vip,
        storageBytes: 10 * 1024 * MEBIBYTE,
      },
    }))

    expect(wrapper.text()).toContain('above the 1024 MB maximum')

    await wrapper.find('[data-testid="admin-user-storage-files"]')
      .setValue('30')

    expect(wrapper.text()).not.toContain('Enter 0 to 1024 MB')
    expect(wrapper.find('[data-testid="admin-user-storage-save"]')
      .classes()).not.toContain('btn-disabled')

    await wrapper.find('[data-testid="admin-user-storage-mb"]')
      .setValue('20000')

    expect(wrapper.text()).toContain('Enter 0 to 10240 MB')
  })
})
