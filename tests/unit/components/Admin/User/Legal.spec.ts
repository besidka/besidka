import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Legal from '../../../../../app/components/Admin/User/Legal.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)

const CONSENTS = {
  termsVersion: '2026-11-a',
  termsAcceptedDay: '2026-11-20',
  ageConfirmed: true,
  sensitiveConsent: 'none' as const,
}

async function mountLegal(emailOptOutDay: string | null) {
  return await mountSuspended(Legal, {
    props: {
      userId: 12,
      consents: CONSENTS,
      legal: {
        emailOptOutDay,
        dismissedNoticeIds: ['2026-11-privacy'],
        noticeEmails: [{
          noticeId: '2026-12-feedback',
          status: 'sent',
          day: '2026-12-10',
        }],
      },
    },
  })
}

describe('AdminUserLegal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({})
  })

  it('shows the accepted version, notice emails and closed banners', async () => {
    const wrapper = await mountLegal(null)

    expect(wrapper.find('[data-testid="admin-user-legal-terms"]').text())
      .toContain('Version 2026-11-a, 2026-11-20')
    expect(wrapper.find('[data-testid="admin-user-legal-notice-emails"]')
      .text()).toContain('2026-12-feedback')
    expect(wrapper.find('[data-testid="admin-user-legal-dismissed"]').text())
      .toContain('2026-11-privacy')
  })

  it('turns legal notice emails off for the account', async () => {
    const wrapper = await mountLegal(null)
    const toggle = wrapper.find('[data-testid="admin-user-legal-emails"]')

    expect((toggle.element as HTMLInputElement).checked).toBe(true)

    await toggle.trigger('change')

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/admin/legal/opt-outs', {
      method: 'POST',
      body: { userId: 12 },
    })
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('turns them back on', async () => {
    const wrapper = await mountLegal('2026-12-01')
    const toggle = wrapper.find('[data-testid="admin-user-legal-emails"]')

    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    expect(wrapper.text()).toContain('Off since 2026-12-01')

    await toggle.trigger('change')

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/legal/opt-outs/12/remove',
      { method: 'POST' },
    )
  })
})
