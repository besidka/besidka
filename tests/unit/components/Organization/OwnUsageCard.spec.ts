import type { OrganizationOwnUsagePayload } from '#shared/types/organization-usage.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import OwnUsageCard from '../../../../app/components/Organization/OwnUsageCard.vue'

const mocks = vi.hoisted(() => ({ lazyFetch: vi.fn() }))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'member',
  canUse: true,
  isTwoFactorMissing: false,
  isSuspended: false,
  seats: null,
  telemetryHost: null,
}

async function mountCard(
  overrides: Partial<OrganizationOwnUsagePayload> | null = {},
) {
  mocks.lazyFetch.mockReturnValue({
    data: ref(overrides && {
      month: '2026-12',
      cost: 1.5,
      requests: 12,
      unpricedRequests: 0,
      monthlyLimit: null,
      ...overrides,
    }),
    status: ref(overrides ? 'success' : 'error'),
    error: ref(overrides ? null : new Error('No')),
    refresh: vi.fn(),
  })

  return await mountSuspended(OwnUsageCard, { props: { organization } })
}

describe('a member\'s own usage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the cost without a word about a limit', async () => {
    const wrapper = await mountCard()

    expect(wrapper.text()).toContain('$1.50')
    expect(wrapper.text()).toContain('None')
    expect(wrapper.find('[data-testid="organization-own-usage-limit"]')
      .exists()).toBe(false)
  })

  it('says when the limit starts again', async () => {
    const wrapper = await mountCard({ monthlyLimit: 20 })
    const limit = wrapper.get('[data-testid="organization-own-usage-limit"]')

    expect(limit.text()).toMatch(/^The limit starts again on \w+ 1 \(UTC\)\.$/)
  })

  it('says what to do at the limit', async () => {
    const wrapper = await mountCard({ cost: 20, monthlyLimit: 20 })
    const limit = wrapper.get('[data-testid="organization-own-usage-limit"]')

    expect(limit.text()).toContain('You reached the limit')
    expect(limit.text()).toContain('Ask an owner or admin')
  })

  it('offers to load again after an error', async () => {
    const wrapper = await mountCard(null)

    expect(wrapper.text()).toContain('Your usage did not load.')
  })
})
