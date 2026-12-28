import type { VueWrapper } from '@vue/test-utils'
import type {
  OrganizationDomainItem,
  OrganizationJoinRequestItem,
} from '#shared/types/organization-domains.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import DomainsCard from '../../../../app/components/Organization/DomainsCard.vue'
import JoinRequestsCard from '../../../../app/components/Organization/JoinRequestsCard.vue'

const mocks = vi.hoisted(() => ({
  change: vi.fn(),
  announce: vi.fn(),
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
}))

mockNuxtImport('changeOrganization', () => mocks.change)
mockNuxtImport('announceDomainCheck', () => mocks.announce)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

const organization: OrganizationDetail = {
  id: '1',
  name: 'Acme',
  slug: 'acme',
  logoUrl: null,
  role: 'owner',
  canUse: true,
  isTwoFactorMissing: false,
  seats: { total: 10, members: 3, openInvitations: 0, left: 7 },
  telemetryHost: null,
}

const PATH = '/api/v1/organizations/acme'

function buildDomain(
  values: Partial<OrganizationDomainItem> = {},
): OrganizationDomainItem {
  return {
    id: '5',
    domain: 'acme.example',
    state: 'unverified',
    joinMode: 'approval',
    recordName: '_besidka.acme.example',
    recordValue: 'besidka-domain-verification=abc',
    provenAt: null,
    endsAt: null,
    ...values,
  }
}

const joinRequest: OrganizationJoinRequestItem = {
  id: '9',
  name: 'Ann Lee',
  email: 'ann@acme.example',
  requestedAt: '2026-12-26T00:00:00.000Z',
}

const CountdownStub = {
  props: ['text'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

function answerWith(data: unknown, error: unknown = null) {
  mocks.lazyFetch.mockReturnValue({
    data: ref(data),
    status: ref(error ? 'error' : 'success'),
    error: ref(error),
    refresh: mocks.refresh,
  })
}

async function mountCard(
  component: Parameters<typeof mountSuspended>[0],
  role: OrganizationDetail['role'] = 'owner',
): Promise<VueWrapper> {
  return await mountSuspended(component, {
    props: { organization: { ...organization, role } } as never,
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="${id}"]`)
}

describe('the domains of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.change.mockResolvedValue({})
    answerWith({ domains: [buildDomain()] })
  })

  it('shows the DNS record until the domain is verified', async () => {
    const wrapper = await mountCard(DomainsCard)
    const record = byTestId(wrapper, 'organization-domain-record-5').text()

    expect(record).toContain('_besidka.acme.example')
    expect(record).toContain('besidka-domain-verification=abc')
    expect(byTestId(wrapper, 'organization-domain-state-5').text())
      .toBe('Not verified')

    answerWith({ domains: [buildDomain({ state: 'verified' })] })

    const verified = await mountCard(DomainsCard)

    expect(byTestId(verified, 'organization-domain-record-5').exists())
      .toBe(false)
    expect(byTestId(verified, 'organization-domain-check-5').exists())
      .toBe(false)
  })

  it('tells until when a missing record keeps working', async () => {
    answerWith({
      domains: [buildDomain({
        state: 'missing',
        endsAt: '2026-12-30T10:00:00.000Z',
      })],
    })

    const wrapper = await mountCard(DomainsCard)

    expect(byTestId(wrapper, 'organization-domain-5').text())
      .toContain('Put it back before')
    expect(byTestId(wrapper, 'organization-domain-record-5').exists())
      .toBe(true)
  })

  it('checks the record and tells the answer', async () => {
    const checked = buildDomain({ state: 'verified' })
    const wrapper = await mountCard(DomainsCard)

    mocks.change.mockResolvedValue(checked)
    await byTestId(wrapper, 'organization-domain-check-5').trigger('click')
    await flushPromises()

    expect(mocks.change)
      .toHaveBeenCalledWith(`${PATH}/domains/5/check`, 'POST')
    expect(mocks.announce).toHaveBeenCalledWith(checked)
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('saves how people join, and deletes a domain', async () => {
    const wrapper = await mountCard(DomainsCard)

    await byTestId(wrapper, 'organization-domain-mode-5').setValue('join')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      `${PATH}/domains/5`, 'PUT', { joinMode: 'join' },
    )

    await byTestId(wrapper, 'organization-domain-delete-5').trigger('click')
    await flushPromises()

    expect(mocks.change)
      .toHaveBeenCalledWith(`${PATH}/domains/5`, 'DELETE')
  })

  it('shows the saved choice again when the change failed', async () => {
    const wrapper = await mountCard(DomainsCard)

    mocks.change.mockRejectedValue(new Error('No'))
    await byTestId(wrapper, 'organization-domain-mode-5').setValue('join')
    await flushPromises()

    expect((byTestId(wrapper, 'organization-domain-mode-5')
      .element as HTMLSelectElement).value).toBe('approval')
  })

  it('adds a domain', async () => {
    const wrapper = await mountCard(DomainsCard)

    await wrapper.find('form input').setValue('new.example')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      `${PATH}/domains`, 'POST', { domain: 'new.example' },
    )
  })

  it('is read only for an admin', async () => {
    const wrapper = await mountCard(DomainsCard, 'admin')

    expect(byTestId(wrapper, 'organization-domains-owner-only').exists())
      .toBe(true)
    expect(wrapper.find('form').exists()).toBe(false)
    expect(byTestId(wrapper, 'organization-domain-check-5').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-domain-delete-5').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-domain-mode-5')
      .attributes('disabled')).toBeDefined()
  })
})

describe('the people who ask to join', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.change.mockResolvedValue({})
    answerWith({ requests: [joinRequest] })
  })

  it('shows nothing while nobody asks', async () => {
    answerWith({ requests: [] })

    const wrapper = await mountCard(JoinRequestsCard)

    expect(byTestId(wrapper, 'organization-join-requests').exists())
      .toBe(false)
  })

  it('says so when the list did not load', async () => {
    answerWith(null, { status: 500 })

    const wrapper = await mountCard(JoinRequestsCard)

    expect(wrapper.text()).toContain('The requests to join did not load.')
  })

  it.each(['approve', 'decline'])('sends %s', async (action) => {
    const wrapper = await mountCard(JoinRequestsCard)

    expect(byTestId(wrapper, 'organization-join-request-9').text())
      .toContain('Ann Lee')
    await byTestId(wrapper, `organization-join-${action}-9`).trigger('click')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(
      `${PATH}/join-requests/9/${action}`, 'POST',
    )
    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })
})
