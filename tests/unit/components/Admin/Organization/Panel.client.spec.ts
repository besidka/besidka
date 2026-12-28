import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { UiCountdownButton } from '#components'
import Panel from '../../../../../app/components/Admin/Organization/Panel.client.vue'

const API_PATH = '/api/v1/admin/organizations/7'
const GIGABYTE = 1024 ** 3

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  refreshNuxtData: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('refreshNuxtData', () => mocks.refreshNuxtData)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())

const organization: AdminOrganizationDetail = {
  id: 7,
  name: 'Acme',
  slug: 'acme',
  createdDay: '2026-12-01',
  isSuspended: false,
  suspendedDay: null,
  seats: 10,
  telemetryHost: null,
  isDefaultSeats: true,
  storage: { usedBytes: 3 * GIGABYTE, totalBytes: 5 * GIGABYTE, items: 2 },
  isDefaultStorage: false,
  members: 4,
  membersByRole: { owner: 1, admin: 0, member: 3 },
  openInvitations: 2,
  owners: [{ id: 5, name: 'Owner', email: 'owner@example.test' }],
  ownersTotal: 1,
  blockedFeatures: ['voice-chat'],
}

async function mountPanel(
  overrides: Partial<AdminOrganizationDetail> = {},
  error: unknown = null,
  reloaded: Partial<AdminOrganizationDetail> = {},
) {
  const detail = ref(error ? null : { ...organization, ...overrides })

  mocks.refresh.mockImplementation(async () => {
    detail.value = { ...detail.value!, ...reloaded }
  })
  mocks.lazyFetch.mockImplementation((url: string | (() => string)) => {
    const isAudit = url === '/api/v1/admin/audit'

    return {
      data: isAudit ? ref({ entries: [] }) : detail,
      status: ref(error && !isAudit ? 'error' : 'success'),
      error: ref(isAudit ? null : error),
      refresh: mocks.refresh,
    }
  })

  return await mountSuspended(Panel, { props: { organizationId: 7 } })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="admin-organization-${id}"]`)
}

describe('AdminOrganizationPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({ isChanged: true })
  })

  it('shows numbers, owners and what stays inside', async () => {
    const wrapper = await mountPanel()

    expect(byTestId(wrapper, 'details-members').text())
      .toBe('1 owner, 3 members')
    expect(byTestId(wrapper, 'details-invitations').text()).toBe('2')
    expect(byTestId(wrapper, 'owners').text()).toContain('owner@example.test')
    expect(byTestId(wrapper, 'seats-usage').text()).toBe('4 of 10 used')
    expect(byTestId(wrapper, 'seats-default').exists()).toBe(false)
    expect(mocks.lazyFetch.mock.calls.find((call) => {
      return call[0] === '/api/v1/admin/audit'
    })?.[1].query.value).toEqual({ targetOrganizationId: 7 })
  })

  it('saves the storage of the shared projects', async () => {
    const wrapper = await mountPanel()
    const input = byTestId(wrapper, 'storage-input')

    expect(byTestId(wrapper, 'storage-usage').text()).toBe('3 GB of 5 GB used')

    await input.setValue(101)
    expect(byTestId(wrapper, 'storage-hint').text())
      .toBe('Enter a whole number from 1 to 100')
    await input.setValue(2)
    expect(byTestId(wrapper, 'storage-hint').text())
      .toContain('Nothing is deleted.')
    await byTestId(wrapper, 'storage').get('form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      `${API_PATH}/storage`, { method: 'PUT', body: { gigabytes: 2 } },
    )
    expect(mocks.refresh).toHaveBeenCalledOnce()

    await byTestId(wrapper, 'storage-default').trigger('click')
    await flushPromises()
    expect(mocks.fetch).toHaveBeenLastCalledWith(
      `${API_PATH}/storage`, { method: 'PUT', body: { gigabytes: null } },
    )
  })

  it('saves the seats and loads the panel and the list again', async () => {
    const wrapper = await mountPanel()
    const input = byTestId(wrapper, 'seats-input')

    await input.setValue(0)
    expect(byTestId(wrapper, 'seats-hint').text())
      .toBe('Enter a whole number from 1 to 1000')
    await input.setValue(2)
    expect(byTestId(wrapper, 'seats-hint').text())
      .toContain('Nobody is removed.')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(`${API_PATH}/seats`, {
      method: 'PUT', body: { seats: 2 },
    })
    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(mocks.refreshNuxtData).toHaveBeenCalledWith([
      'admin-organization-history:7', 'admin-organizations-list',
    ])
  })

  it('keeps a typed number of seats when another change reloads', async () => {
    const wrapper = await mountPanel({}, null, { blockedFeatures: [] })
    const input = byTestId(wrapper, 'seats-input').element as HTMLInputElement

    await byTestId(wrapper, 'seats-input').setValue(25)
    await byTestId(wrapper, 'feature-voice-chat').setValue(true)
    await flushPromises()

    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(input.value).toBe('25')
    expect(byTestId(wrapper, 'seats-save').attributes('disabled'))
      .toBeUndefined()
  })

  it('shows the saved number when the seats themselves changed', async () => {
    const wrapper = await mountPanel(
      { seats: 25, isDefaultSeats: false },
      null,
      { seats: 10, isDefaultSeats: true },
    )
    const input = byTestId(wrapper, 'seats-input').element as HTMLInputElement

    await byTestId(wrapper, 'seats-input').setValue(40)
    await byTestId(wrapper, 'seats-default').trigger('click')
    await flushPromises()

    expect(input.value).toBe('10')
  })

  it('goes back to the default number of seats', async () => {
    const wrapper = await mountPanel({ seats: 25, isDefaultSeats: false })

    await byTestId(wrapper, 'seats-default').trigger('click')

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/seats`, {
      method: 'PUT', body: { seats: null },
    })
  })

  it('blocks and allows features, and undoes a failed switch', async () => {
    const wrapper = await mountPanel()
    const voice = byTestId(wrapper, 'feature-voice-chat')
    const google = byTestId(wrapper, 'feature-google')

    expect((voice.element as HTMLInputElement).checked).toBe(false)
    await voice.setValue(true)
    await flushPromises()
    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/features`, {
      method: 'PUT', body: { feature: 'voice-chat', isAllowed: true },
    })
    expect(mocks.success).toHaveBeenCalledWith('Voice chat allowed')

    mocks.fetch.mockRejectedValue(new Error('No'))
    await google.setValue(false)
    await flushPromises()

    expect((google.element as HTMLInputElement).checked).toBe(true)
    expect(mocks.error).toHaveBeenCalledOnce()
  })

  it('suspends after the countdown', async () => {
    const wrapper = await mountPanel()

    await byTestId(wrapper, 'suspend').trigger('click')
    expect(mocks.fetch).not.toHaveBeenCalled()

    wrapper.getComponent(UiCountdownButton).vm.$emit('confirm')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/suspend`, {
      method: 'POST',
    })
    expect(mocks.success).toHaveBeenCalledWith('Acme is suspended')
  })

  it('restores with one press', async () => {
    const wrapper = await mountPanel({
      isSuspended: true, suspendedDay: '2026-12-27',
    })

    expect(byTestId(wrapper, 'suspend').exists()).toBe(false)
    expect(byTestId(wrapper, 'suspension-text').text())
      .toContain('Suspended on 2026-12-27')
    await byTestId(wrapper, 'restore').trigger('click')

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/restore`, {
      method: 'POST',
    })
  })

  it('tells a missing organization from a failed load', async () => {
    const missing = await mountPanel({}, { statusCode: 404 })
    const failed = await mountPanel({}, { statusCode: 500 })

    expect(byTestId(missing, 'not-found').exists()).toBe(true)
    expect(byTestId(missing, 'error').exists()).toBe(false)
    expect(byTestId(failed, 'error').text()).toContain('Retry')
  })
})
