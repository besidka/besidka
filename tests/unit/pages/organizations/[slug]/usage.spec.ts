import type {
  KeyUsageTotals,
  OrganizationLimitEventItem,
  OrganizationUsageMember,
  OrganizationUsagePayload,
} from '#shared/types/organization-usage.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref, toValue } from 'vue'
import { addUsageMonths, toUsageMonth } from '#shared/utils/key-usage'
import UsagePage from '../../../../../app/pages/organizations/[slug]/usage.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  navigateTo: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

const API_PATH = '/api/v1/organizations/acme/usage'
const month = toUsageMonth(new Date())
const lastMonth = addUsageMonths(month, -1)

const usage = ref<OrganizationUsagePayload | null>(null)
const events = ref<OrganizationLimitEventItem[]>([])
const status = ref('success')
const route = reactive<{ query: Record<string, string> }>({ query: {} })

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('navigateTo', () => mocks.navigateTo)
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())

const organization: OrganizationDetail = {
  id: '3',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  isSuspended: false,
  seats: null,
}

function buildTotals(overrides: Partial<KeyUsageTotals> = {}): KeyUsageTotals {
  return {
    cost: 0,
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedRequests: 0,
    unpricedRequests: 0,
    ...overrides,
  }
}

function buildMember(
  userId: string,
  overrides: Partial<OrganizationUsageMember> = {},
): OrganizationUsageMember {
  return {
    ...buildTotals(),
    userId,
    name: `Person ${userId}`,
    email: `person-${userId}@example.com`,
    role: 'member',
    isYou: false,
    hasOwnLimit: false,
    monthlyLimit: null,
    ...overrides,
  }
}

function buildUsage(
  overrides: Partial<OrganizationUsagePayload> = {},
): OrganizationUsagePayload {
  return {
    month,
    months: [month, lastMonth],
    member: null,
    totals: buildTotals({
      cost: 12.5, requests: 1200, inputTokens: 1500, outputTokens: 300,
    }),
    features: [{ ...buildTotals({ cost: 12, requests: 3 }), feature: 'chat' }],
    models: [{
      ...buildTotals({ cost: 12, requests: 3 }),
      provider: 'deepseek',
      model: 'unknown-model',
    }],
    members: [
      buildMember('1', { role: 'owner', isYou: true, cost: 12 }),
      buildMember('2', { cost: 0.5 }),
    ],
    memberMonthlyLimit: null,
    ...overrides,
  }
}

const CountdownStub = {
  props: ['text'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountPage(overrides: Partial<OrganizationDetail> = {}) {
  return await mountSuspended(UsagePage, {
    props: { organization: { ...organization, ...overrides } },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="${id}"]`)
}

enableAutoUnmount(afterEach)

describe('usage of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usage.value = buildUsage()
    events.value = []
    status.value = 'success'
    route.query = {}
    mocks.fetch.mockResolvedValue({})
    mocks.lazyFetch.mockImplementation((path: unknown) => {
      const isHistory = toValue(path as string) === `${API_PATH}/history`

      return {
        data: isHistory ? ref({ events: events.value }) : usage,
        status,
        error: ref(null),
        refresh: mocks.refresh,
      }
    })
  })

  it('shows the totals, the features and the models', async () => {
    const wrapper = await mountPage()
    const totals = byTestId(wrapper, 'organization-usage-totals').text()

    expect(totals).toContain('$12.50')
    expect(totals).toContain('1,200')
    expect(byTestId(wrapper, 'organization-usage-features').text())
      .toContain('Chats')

    const models = byTestId(wrapper, 'organization-usage-models').text()

    expect(models).toContain('unknown-model')
    expect(models).toContain('DeepSeek')
    expect(byTestId(wrapper, 'organization-usage-empty').exists()).toBe(false)
  })

  it('says when nothing was used', async () => {
    usage.value = buildUsage({
      totals: buildTotals(), features: [], models: [],
    })

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-usage-empty').exists()).toBe(true)
    expect(byTestId(wrapper, 'organization-usage-models').exists()).toBe(false)
  })

  it('never shows an unknown price as free', async () => {
    const unpriced = buildTotals({ requests: 2, unpricedRequests: 2 })

    usage.value = buildUsage({
      totals: unpriced,
      features: [],
      models: [{ ...unpriced, provider: 'openrouter', model: 'vendor/new' }],
    })

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-usage-models').text())
      .toContain('Unknown')
    expect(byTestId(wrapper, 'organization-usage').text())
      .toContain('The price of 2 requests is unknown')
  })

  it('keeps the month and the person in the address', async () => {
    route.query = { member: '2' }

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-usage-month').setValue(lastMonth)
    expect(mocks.navigateTo).toHaveBeenLastCalledWith(
      { query: { month: lastMonth, member: '2' } },
      { replace: true },
    )

    await byTestId(wrapper, 'organization-usage-member').setValue('')
    expect(mocks.navigateTo).toHaveBeenLastCalledWith(
      { query: { month: undefined, member: undefined } },
      { replace: true },
    )
  })

  it('offers to load again after an error', async () => {
    usage.value = null
    status.value = 'error'

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-usage').text())
      .toContain('The usage did not load.')
    expect(byTestId(wrapper, 'organization-usage-totals').exists()).toBe(false)
  })

  it('says who reached the limit, only in the current month', async () => {
    const members = [buildMember('2', { cost: 5, monthlyLimit: 5 })]

    usage.value = buildUsage({ members })

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-usage-reached-2').text())
      .toContain('The limit is reached')

    usage.value = buildUsage({ members, month: lastMonth })
    await flushPromises()

    expect(byTestId(wrapper, 'organization-usage-reached-2').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-usage-member-2').text())
      .toContain('limit now $5')
  })

  it('names people who are gone and gives them no limit', async () => {
    usage.value = buildUsage({
      members: [
        buildMember('0', { name: null, email: null, role: null, cost: 1 }),
        buildMember('4', { role: null, cost: 2 }),
      ],
    })

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-usage-member-0').text())
      .toContain('Deleted accounts')
    expect(byTestId(wrapper, 'organization-usage-member-4').text())
      .toContain('(left)')
    expect(byTestId(wrapper, 'organization-usage-limit-0').exists()).toBe(false)
    expect(byTestId(wrapper, 'organization-usage-limit-4').exists()).toBe(false)
  })

  it('lets only an owner change the limit of an owner', async () => {
    const owner = await mountPage()
    const admin = await mountPage({ role: 'admin' })

    expect(byTestId(owner, 'organization-usage-limit-1').exists()).toBe(true)
    expect(byTestId(admin, 'organization-usage-limit-1').exists()).toBe(false)
    expect(byTestId(admin, 'organization-usage-limit-2').exists()).toBe(true)
  })

  it('saves the limit of one member', async () => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-usage-limit-2').trigger('click')

    const isSaveOff = () => {
      return byTestId(wrapper, 'organization-member-limit-save')
        .classes('btn-disabled')
    }
    const form = byTestId(wrapper, 'organization-member-limit-form')

    await byTestId(wrapper, 'organization-member-limit-kind')
      .setValue('amount')
    expect(isSaveOff()).toBe(true)

    await byTestId(wrapper, 'organization-member-limit-amount').setValue('0')
    expect(isSaveOff()).toBe(true)

    await byTestId(wrapper, 'organization-member-limit-amount')
      .setValue('12.5')
    await form.trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/members/2`, {
      method: 'PUT', body: { limit: 12.5 },
    })
    expect(mocks.refresh).toHaveBeenCalled()
    expect(byTestId(wrapper, 'organization-member-limit-form').exists())
      .toBe(false)
  })

  it('takes a member back to the limit of everybody', async () => {
    usage.value = buildUsage({
      memberMonthlyLimit: 20,
      members: [buildMember('2', { hasOwnLimit: true })],
    })

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-usage-limit-2').trigger('click')

    const kind = byTestId(wrapper, 'organization-member-limit-kind')

    expect((kind.element as HTMLSelectElement).value).toBe('none')
    expect(kind.text()).toContain('Same as everybody ($20)')

    await kind.setValue('default')
    await byTestId(wrapper, 'organization-member-limit-form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/members/2`, {
      method: 'PUT', body: { limit: 'default' },
    })
  })

  it('saves and removes the limit of everybody', async () => {
    const wrapper = await mountPage()
    const card = byTestId(wrapper, 'organization-limit')

    expect(byTestId(wrapper, 'organization-limit-remove').exists()).toBe(false)

    await byTestId(wrapper, 'organization-limit-amount').setValue('20')
    await card.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/limit`, {
      method: 'PUT', body: { limit: 20 },
    })
    expect(mocks.success).toHaveBeenCalledWith('Each member has $20 a month')

    usage.value = buildUsage({ memberMonthlyLimit: 20 })
    await flushPromises()
    await byTestId(wrapper, 'organization-limit-remove').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_PATH}/limit`, {
      method: 'PUT', body: { limit: null },
    })
  })

  it('keeps the typed amount when it was not saved', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const wrapper = await mountPage()
    const amount = byTestId(wrapper, 'organization-limit-amount')

    await amount.setValue('20')
    await byTestId(wrapper, 'organization-limit').get('form').trigger('submit')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalledOnce()
    expect(mocks.success).not.toHaveBeenCalled()
    expect((amount.element as HTMLInputElement).value).toBe('20')
  })

  it('tells who changed a limit', async () => {
    const event = { actorName: 'Olena', createdAt: '2026-12-27T00:00:00.000Z' }

    events.value = [
      { ...event, id: '1', action: 'limit-set', amount: 20, memberName: null },
      {
        ...event, id: '2', action: 'member-limit-none', amount: null,
        memberName: 'Taras',
      },
      {
        ...event, id: '3', action: 'member-limit-set', amount: 5,
        memberName: null, actorName: null,
      },
    ]

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-limit-event-1').text())
      .toContain('Limit for each member: $20')
    expect(byTestId(wrapper, 'organization-limit-event-2').text())
      .toContain('No limit for Taras')
    expect(byTestId(wrapper, 'organization-limit-event-3').text())
      .toContain('Limit of a deleted account: $5')
  })
})
