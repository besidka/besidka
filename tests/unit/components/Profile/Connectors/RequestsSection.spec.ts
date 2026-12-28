import type {
  MemberConnectorRequest,
  MemberOrganizationConnectors,
} from '#shared/types/organization-connectors.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RequestsSection from '../../../../../app/components/Profile/Connectors/RequestsSection.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('refreshConnectors', () => mocks.refresh)
mockNuxtImport('useSuccessMessage', () => mocks.success)

const STATUS = '[data-testid="connector-request-status"]'
const TAKE_BACK = '[data-testid="connector-request-take-back"]'
const BROWSE = '[data-testid="connectors-requests-browse"]'

function createRequest(
  overrides: Partial<MemberConnectorRequest> = {},
): MemberConnectorRequest {
  return {
    id: '7',
    title: 'Tracker',
    host: 'mcp.tracker.example.com',
    presetId: null,
    status: 'pending',
    isBlocked: false,
    reason: 'For my sprint',
    answerNote: null,
    requestedAt: '2026-12-20T00:00:00.000Z',
    answeredAt: null,
    connectorId: null,
    ...overrides,
  }
}

function mountSection(
  overrides: Partial<MemberOrganizationConnectors> = {},
  canBrowse = true,
) {
  return mountSuspended(RequestsSection, {
    props: {
      organization: {
        organizationName: 'Acme',
        rule: 'listed',
        listed: [],
        refusals: {},
        canAsk: true,
        requests: [createRequest()],
        ...overrides,
      },
      canBrowse,
    },
  })
}

describe('Profile/Connectors/RequestsSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({ success: true })
  })

  it.each([
    [{ status: 'pending' as const }, 'Waiting', true],
    [{ status: 'approved' as const }, 'Approved', false],
    [{ status: 'declined' as const }, 'Declined', false],
    [
      { status: 'declined' as const, isBlocked: true },
      'Blocked by your organization',
      false,
    ],
  ])('shows the state %o as %s', async (overrides, label, canTakeBack) => {
    const wrapper = await mountSection({
      requests: [createRequest(overrides)],
    })

    expect(wrapper.get(STATUS).text()).toBe(label)
    expect(wrapper.find(TAKE_BACK).exists()).toBe(canTakeBack)
  })

  it('shows the note of the answer', async () => {
    const wrapper = await mountSection({
      requests: [createRequest({
        status: 'declined', answerNote: 'Use the other one',
      })],
    })

    expect(wrapper.text()).toContain('Use the other one')
  })

  it('takes a request back', async () => {
    const wrapper = await mountSection()

    await wrapper.get(TAKE_BACK).trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/connectors/requests/7', {
      method: 'DELETE',
    })
    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(mocks.success).toHaveBeenCalledOnce()
  })

  it('leads to the directory only when it is there', async () => {
    const wrapper = await mountSection()

    await wrapper.get(BROWSE).trigger('click')

    expect(wrapper.emitted('browse')).toHaveLength(1)
    expect((await mountSection({}, false)).find(BROWSE).exists()).toBe(false)
  })

  it('offers no new request to who cannot ask', async () => {
    const wrapper = await mountSection({ canAsk: false })

    expect(wrapper.find('[data-testid="connectors-requests-address"]')
      .exists()).toBe(false)
    expect(wrapper.find(STATUS).exists()).toBe(true)
  })
})
