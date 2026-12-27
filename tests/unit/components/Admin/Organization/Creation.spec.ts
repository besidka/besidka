import type { AdminOrganizationCreation } from '#shared/types/admin-organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { AdminUserSearch, UiCountdownButton } from '#components'
import Creation from '../../../../../app/components/Admin/Organization/Creation.vue'

const API_PATH = '/api/v1/admin/organizations/creation'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())

const person = {
  grantId: 3, userId: 12, name: 'Ann', email: 'ann@example.test',
}

async function mountCard(overrides: Partial<AdminOrganizationCreation> = {}) {
  mocks.lazyFetch.mockReturnValue({
    data: ref({
      mode: 'chosen',
      canOpenToEveryone: true,
      people: [person],
      ...overrides,
    }),
    status: ref('success'),
    error: ref(null),
    refresh: mocks.refresh,
  })

  return await mountSuspended(Creation)
}

function radio(wrapper: VueWrapper, mode: string) {
  return wrapper.get<HTMLInputElement>(
    `[data-testid="admin-organization-creation-${mode}"]`,
  )
}

function readHint(wrapper: VueWrapper): string {
  return wrapper.get('[data-testid="admin-organization-creation-hint"]').text()
}

describe('AdminOrganizationCreation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({})
  })

  it('saves another choice at once', async () => {
    const wrapper = await mountCard()

    expect(radio(wrapper, 'chosen').element.checked).toBe(true)
    await radio(wrapper, 'nobody').setValue()
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(API_PATH, {
      method: 'PUT', body: { mode: 'nobody' },
    })
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('shows the saved choice again when saving fails', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const wrapper = await mountCard()

    await radio(wrapper, 'everyone').setValue()
    await flushPromises()

    expect(radio(wrapper, 'chosen').element.checked).toBe(true)
    expect(radio(wrapper, 'everyone').element.checked).toBe(false)
    expect(mocks.error).toHaveBeenCalledOnce()
  })

  it('locks everyone while the site cannot open features', async () => {
    const wrapper = await mountCard({ canOpenToEveryone: false })

    expect(radio(wrapper, 'everyone').attributes('disabled')).toBeDefined()
    expect(radio(wrapper, 'nobody').attributes('disabled')).toBeUndefined()
    expect(readHint(wrapper)).toContain('Everyone is locked')
  })

  it('names a rule of the Features page', async () => {
    const wrapper = await mountCard({ mode: 'custom' })

    expect(wrapper.findAll('input[type="radio"]').some((input) => {
      return (input.element as HTMLInputElement).checked
    })).toBe(false)
    expect(readHint(wrapper)).toContain('A rule from the Features page')
  })

  it('hides the list while everyone can create one', async () => {
    const wrapper = await mountCard({ mode: 'everyone' })

    expect(wrapper.find('[data-testid="admin-organization-creators"]')
      .exists()).toBe(false)
    expect(wrapper.findComponent(AdminUserSearch).exists()).toBe(false)
  })

  it('adds a person once and removes one after the countdown', async () => {
    const wrapper = await mountCard()
    const search = wrapper.getComponent(AdminUserSearch)

    search.vm.$emit('select', { id: 12, email: 'ann@example.test' } as never)
    await flushPromises()
    expect(mocks.fetch).not.toHaveBeenCalled()

    search.vm.$emit('select', { id: 20, email: 'ben@example.test' } as never)
    await flushPromises()
    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_PATH}/people`, {
      method: 'POST', body: { userId: 20 },
    })

    wrapper.getComponent(UiCountdownButton).vm.$emit('confirm')
    await flushPromises()
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      '/api/v1/admin/features/grants/3/revoke', { method: 'POST' },
    )
  })
})
