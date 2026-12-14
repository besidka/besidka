import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import FeedbackStats from '../../../../app/components/Admin/FeedbackStats.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

function createStats(overrides: Record<string, unknown> = {}) {
  return {
    average: 3.5,
    accounts: 2,
    perStar: [
      { rating: 1, count: 0 },
      { rating: 2, count: 1 },
      { rating: 3, count: 0 },
      { rating: 4, count: 0 },
      { rating: 5, count: 1 },
    ],
    last30Days: { count: 4, average: 3 },
    open: 3,
    changes: {
      last30Days: { first: 2, up: 1, down: 1, same: 0 },
      allTime: { first: 2, up: 1, down: 1, same: 0 },
      accountsChanged: 2,
      averageShift: 0,
    },
    transitions: [
      { from: 2, to: 5, count: 1 },
      { from: 4, to: 1, count: 1 },
    ],
    recentChanges: [{
      createdAt: '2026-12-14T10:00:00.000Z',
      from: 2,
      to: 5,
      change: 'up',
      channel: 'help',
      feedbackId: 'fb_one',
    }],
    ...overrides,
  }
}

async function mountStats(stats: Record<string, unknown>, refreshKey = 0) {
  mocks.lazyFetch.mockImplementation(() => {
    return {
      data: ref(stats),
      status: ref('success'),
      error: ref(null),
      refresh: mocks.refresh,
    }
  })

  const wrapper = await mountSuspended(FeedbackStats, {
    props: { refreshKey },
  })

  await flushPromises()

  return wrapper
}

describe('Admin/FeedbackStats', () => {
  beforeEach(() => {
    mocks.lazyFetch.mockReset()
    mocks.refresh.mockReset()
  })

  it('shows the average, the last 30 days and the open count', async () => {
    const wrapper = await mountStats(createStats())

    expect(mocks.lazyFetch.mock.calls[0]![0])
      .toBe('/api/v1/admin/feedback-stats')
    expect(wrapper.get('[data-testid="admin-feedback-stats-average"]').text())
      .toContain('3.5')
    expect(wrapper.get('[data-testid="admin-feedback-stats-recent"]').text())
      .toContain('4')
    expect(wrapper.get('[data-testid="admin-feedback-stats-open"]').text())
      .toContain('3')
  })

  it('shows how opinions change, from and to', async () => {
    const wrapper = await mountStats(createStats())

    expect(wrapper.get('[data-testid="admin-feedback-stats-changes"]')
      .text()).toMatch(/up|better/i)
    expect(wrapper.get('[data-testid="admin-feedback-stats-transitions"]')
      .text()).toContain('2')
    expect(wrapper.find('[data-testid="admin-feedback-stats-recent-changes"]')
      .exists()).toBe(true)
  })

  it('refreshes when the page says something changed', async () => {
    const wrapper = await mountStats(createStats())

    await wrapper.setProps({ refreshKey: 1 })
    await nextTick()

    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })
})
