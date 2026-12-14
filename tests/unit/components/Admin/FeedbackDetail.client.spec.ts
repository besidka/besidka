import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import FeedbackDetail from '../../../../app/components/Admin/FeedbackDetail.client.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('$fetch', () => {
  return (...args: unknown[]) => mocks.fetch(...args)
})
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)

function createDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: 'fb_one',
    createdAt: '2026-12-14T10:00:00.000Z',
    channel: 'help',
    channelLabel: 'Help page',
    rating: 2,
    messagePreview: 'Export is broken',
    message: 'Export is broken',
    imageCount: 1,
    images: [{
      name: '00000000-0000-4000-8000-000000000000.webp',
      type: 'image/webp',
      size: 2048,
    }],
    imagesDeletedAt: null,
    status: 'open',
    name: 'Ada',
    userId: 7,
    account: { id: 7, email: 'ada@example.test', deleted: false },
    replyCount: 0,
    context: { path: '/help', device: 'desktop' },
    model: null,
    clientName: null,
    closedAt: null,
    adminNote: null,
    receiptSentAt: '2026-12-14T10:00:01.000Z',
    ownerNotifiedAt: '2026-12-14T10:00:01.000Z',
    replies: [],
    currentRating: 2,
    ratingHistory: [
      {
        createdAt: '2026-12-01T10:00:00.000Z',
        rating: 4,
        previousRating: null,
        change: 'first',
        channel: 'sidebar',
        feedbackId: null,
      },
      {
        createdAt: '2026-12-14T10:00:00.000Z',
        rating: 2,
        previousRating: 4,
        change: 'down',
        channel: 'help',
        feedbackId: 'fb_one',
      },
    ],
    canReply: true,
    replyBlockedReason: null,
    ...overrides,
  }
}

async function mountDetail(detail: Record<string, unknown>) {
  mocks.lazyFetch.mockImplementation(() => {
    return {
      data: ref(detail),
      status: ref('success'),
      error: ref(null),
      refresh: mocks.refresh,
    }
  })

  const onChanged = vi.fn()
  const onDeleted = vi.fn()
  const wrapper = await mountSuspended(FeedbackDetail, {
    props: { feedbackId: 'fb_one', onChanged, onDeleted },
  })

  await flushPromises()

  return { wrapper, onChanged, onDeleted }
}

describe('Admin/FeedbackDetail', () => {
  beforeEach(() => {
    mocks.lazyFetch.mockReset()
    mocks.fetch.mockReset()
    mocks.refresh.mockReset()
    mocks.success.mockReset()
    mocks.error.mockReset()
  })

  it('shows the message, the screenshots and how the rating moved',
    async () => {
      const { wrapper } = await mountDetail(createDetail())

      expect(wrapper.get('[data-testid="admin-feedback-detail-message"]')
        .text()).toContain('Export is broken')
      expect(wrapper.findAll(
        '[data-testid="admin-feedback-detail-images"] img',
      )).toHaveLength(1)

      const history = wrapper.get(
        '[data-testid="admin-feedback-detail-history"]',
      )

      expect(history.text()).toContain('4 → 2')
      expect(wrapper.get('[data-testid="admin-feedback-delete-images"]')
        .classes()).toContain('hitslop')
      expect(wrapper.get('[data-testid="admin-feedback-delete"]').classes())
        .toContain('hitslop')
    })

  it('sends a reply, closes the feedback and refreshes', async () => {
    mocks.fetch.mockResolvedValue({ emailStatus: 'sent' })

    const { wrapper, onChanged } = await mountDetail(createDetail())

    await wrapper.get('[data-testid="admin-feedback-reply-body"]')
      .setValue('Thanks, fixed in the next release.')
    await wrapper.get('[data-testid="admin-feedback-reply-form"]')
      .trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/feedback/fb_one/reply',
      {
        method: 'POST',
        body: { body: 'Thanks, fixed in the next release.', close: true },
      },
    )
    expect(mocks.success).toHaveBeenCalledWith('Reply sent')
    expect(mocks.refresh).toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalled()
  })

  it('says when a saved reply was not emailed', async () => {
    mocks.fetch.mockResolvedValue({
      emailStatus: 'failed',
      emailErrorCode: 'E_RECIPIENT_SUPPRESSED',
    })

    const { wrapper } = await mountDetail(createDetail())

    await wrapper.get('[data-testid="admin-feedback-reply-body"]')
      .setValue('Hello')
    await wrapper.get('[data-testid="admin-feedback-reply-form"]')
      .trigger('submit')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalledWith(
      'The reply was saved but the email was not sent',
      expect.stringContaining('suppression list'),
    )
  })

  it('explains why a reply is not possible', async () => {
    const { wrapper } = await mountDetail(createDetail({
      canReply: false,
      replyBlockedReason: 'The account was deleted.',
    }))

    expect(wrapper.find('[data-testid="admin-feedback-reply-form"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="admin-feedback-reply-blocked"]')
      .text()).toContain('The account was deleted.')
  })

  it('closes an open feedback', async () => {
    mocks.fetch.mockResolvedValue({})

    const { wrapper } = await mountDetail(createDetail())
    const toggle = wrapper.get('[data-testid="admin-feedback-status-toggle"]')

    expect(toggle.text()).toBe('Close')

    await toggle.trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/feedback/fb_one/status',
      { method: 'POST', body: { status: 'closed' } },
    )
    expect(mocks.success).toHaveBeenCalledWith('Closed')
  })

  it('reopens a closed feedback and refreshes', async () => {
    mocks.fetch.mockResolvedValue({ status: 'open' })

    const { wrapper, onChanged } = await mountDetail(createDetail({
      status: 'closed',
      closedAt: '2026-12-14T11:00:00.000Z',
    }))
    const toggle = wrapper.get('[data-testid="admin-feedback-status-toggle"]')

    expect(toggle.text()).toBe('Reopen')

    await toggle.trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/feedback/fb_one/status',
      { method: 'POST', body: { status: 'open' } },
    )
    expect(mocks.success).toHaveBeenCalledWith('Reopened')
    expect(mocks.refresh).toHaveBeenCalled()
    expect(onChanged).toHaveBeenCalled()
  })
})
