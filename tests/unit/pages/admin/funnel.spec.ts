import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import FunnelPage from '../../../../app/pages/admin/funnel.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

function mockFunnel(data: unknown) {
  mocks.lazyFetch.mockImplementation(() => {
    return {
      data: ref(data),
      status: ref('success'),
      error: ref(null),
      refresh: vi.fn(),
    }
  })
}

describe('admin funnel page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows each step with its share of sign-ups', async () => {
    mockFunnel({
      days: 30,
      steps: [
        { id: 'signed_up', count: 10 },
        { id: 'key_added', count: 6 },
        { id: 'send_attempted', count: 5 },
        { id: 'replied', count: 2 },
        { id: 'send_failed', count: 3 },
        { id: 'key_check_failed', count: 1 },
      ],
      failureReasons: [{
        event: 'first_send_failed',
        provider: 'anthropic',
        reason: 'provider-auth',
        count: 3,
      }],
    })

    const wrapper = await mountSuspended(FunnelPage)
    const keyStep = wrapper.find('[data-testid="admin-funnel-step-key_added"]')

    expect(keyStep.text()).toContain('Added a key')
    expect(keyStep.text()).toContain('6')
    expect(keyStep.text()).toContain('60%')
    expect(wrapper.find('[data-testid="admin-funnel-reasons"]').text())
      .toContain('provider-auth')
  })

  it('asks for the 7-day window when that period is picked', async () => {
    mockFunnel({ days: 30, steps: [], failureReasons: [] })

    const wrapper = await mountSuspended(FunnelPage)
    const query = mocks.lazyFetch.mock.calls[0]?.[1]?.query

    await wrapper.find('[data-testid="admin-funnel-window"] option[value="7"]')
      .setSelected()

    expect(query.days.value).toBe(7)
    expect(wrapper.find('[data-testid="admin-funnel-reasons-empty"]').exists())
      .toBe(true)
  })
})
