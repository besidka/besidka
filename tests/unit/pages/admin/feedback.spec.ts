import {
  mockComponent,
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import FeedbackPage from '../../../../app/pages/admin/feedback.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
  open: vi.fn(),
  close: vi.fn(),
  query: {} as Record<string, string>,
}))

const viewKey = ref<string | null>(null)

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('useSidePanel', () => {
  return () => ({ open: mocks.open, close: mocks.close, viewKey })
})
mockNuxtImport('useRoute', () => {
  return () => ({ query: mocks.query, path: '/admin/feedback' })
})

mockComponent('AdminFeedbackStats', () => {
  return defineComponent({
    setup() {
      return () => h('div', { 'data-testid': 'feedback-stats-stub' })
    },
  })
})

function createItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'fb_one',
    createdAt: '2026-12-14T10:00:00.000Z',
    channel: 'help',
    channelLabel: 'Help page',
    rating: 2,
    messagePreview: 'Export is broken',
    imageCount: 1,
    status: 'open',
    name: 'Ada',
    userId: 7,
    account: { id: 7, email: 'ada@example.test', deleted: false },
    replyCount: 0,
    ...overrides,
  }
}

async function mountPage(
  items: Record<string, unknown>[],
  total?: number,
) {
  mocks.lazyFetch.mockImplementation(() => {
    return {
      data: ref({ items, total: total ?? items.length }),
      status: ref('success'),
      error: ref(null),
      refresh: mocks.refresh,
    }
  })

  const wrapper = await mountSuspended(FeedbackPage)

  await flushPromises()

  return wrapper
}

describe('admin feedback page', () => {
  beforeEach(() => {
    vi.stubGlobal('definePageMeta', vi.fn())
    mocks.lazyFetch.mockReset()
    mocks.refresh.mockReset()
    mocks.open.mockReset()
    mocks.close.mockReset()
    mocks.query = {}
    viewKey.value = null
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the stats and lists rows with stars, place and status',
    async () => {
      const wrapper = await mountPage([
        createItem(),
        createItem({
          id: 'fb_two',
          rating: 5,
          messagePreview: null,
          imageCount: 0,
          status: 'closed',
          channelLabel: 'App (sidebar)',
        }),
      ])

      expect(wrapper.find('[data-testid="feedback-stats-stub"]').exists())
        .toBe(true)

      const low = wrapper.get('[data-testid="admin-feedback-row-fb_one"]')
      const rating = wrapper.get('[data-testid="admin-feedback-row-fb_two"]')

      expect(low.get('[data-testid="admin-feedback-row-rating"]').classes())
        .toContain('badge-error')
      expect(low.text()).toContain('Export is broken')
      expect(low.text()).toContain('Help page')
      expect(low.text()).toContain('Ada')
      expect(rating.text()).toContain('Rating only')
      expect(rating.text()).toContain('App (sidebar)')
      expect(rating.get('[data-testid="admin-feedback-row-rating"]')
        .classes()).not.toContain('badge-error')
    })

  it('asks for open feedback, newest first, by default', async () => {
    await mountPage([])

    const options = mocks.lazyFetch.mock.calls[0]![1]

    expect(mocks.lazyFetch.mock.calls[0]![0]).toBe('/api/v1/admin/feedback')
    expect(options.query.value).toMatchObject({
      status: 'open',
      rating: 'any',
      has: 'any',
      channel: 'any',
      sort: 'newest',
      offset: 0,
    })
  })

  it('says so when there is no feedback', async () => {
    const wrapper = await mountPage([])

    expect(wrapper.get('[data-testid="admin-feedback-empty"]').text())
      .toBe('No feedback.')
  })

  it('opens a row in the side panel', async () => {
    const wrapper = await mountPage([createItem()])

    await wrapper.get('[data-testid="admin-feedback-row-fb_one"]')
      .trigger('click')

    expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({
      viewKey: 'admin-feedback:fb_one',
      props: expect.objectContaining({ feedbackId: 'fb_one' }),
    }))
  })

  it('opens the row named in the link from the owner email', async () => {
    mocks.query = { id: 'fb_fromEmail' }

    await mountPage([])

    expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({
      viewKey: 'admin-feedback:fb_fromEmail',
    }))
  })

  it('ignores a link id that is not a feedback reference', async () => {
    mocks.query = { id: '<script>' }

    await mountPage([])

    expect(mocks.open).not.toHaveBeenCalled()
  })
})
