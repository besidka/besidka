import type { OrganizationSsoPayload } from '#shared/types/organization-sso.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import CompanySignInCard from '../../../../app/components/Organization/CompanySignInCard.vue'

const mocks = vi.hoisted(() => ({
  change: vi.fn(),
  lazyFetch: vi.fn(),
  refresh: vi.fn(),
}))

mockNuxtImport('changeOrganization', () => mocks.change)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

const PATH = '/api/v1/organizations/acme/sso'
const REDIRECT_URL = 'https://besidka.com/api/auth/sso/callback/org-1'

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
const saved: OrganizationSsoPayload = {
  redirectUrl: REDIRECT_URL,
  activeDomains: ['acme.example'],
  provider: {
    issuer: 'https://acme.okta.com', clientId: 'client-1', kind: 'okta',
  },
}

const CountdownStub = {
  props: ['text'],
  emits: ['confirm'],
  template: '<button @click="$emit(\'confirm\')">{{ text }}</button>',
}

async function mountCard(
  values: Partial<OrganizationSsoPayload> | null = {},
  role: OrganizationDetail['role'] = 'owner',
): Promise<VueWrapper> {
  mocks.lazyFetch.mockReturnValue({
    data: ref(values && { ...saved, ...values }),
    status: ref(values ? 'success' : 'error'),
    refresh: mocks.refresh,
  })

  return await mountSuspended(CompanySignInCard, {
    props: { organization: { ...organization, role } },
    global: { stubs: { UiCountdownButton: CountdownStub } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="organization-sso-${id}"]`)
}

describe('the company sign-in of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.change.mockResolvedValue({})
  })

  it('shows the redirect address before anything is saved', async () => {
    const wrapper = await mountCard({ provider: null })

    expect(byTestId(wrapper, 'empty').exists()).toBe(true)
    expect(byTestId(wrapper, 'redirect').text()).toBe(REDIRECT_URL)
    expect(byTestId(wrapper, 'delete').exists()).toBe(false)
  })

  it('says for which addresses it works', async () => {
    const wrapper = await mountCard()

    expect(byTestId(wrapper, 'provider').text()).toContain('Okta')
    expect(byTestId(wrapper, 'state').text()).toBe('On')
    expect(byTestId(wrapper, 'domains').text()).toContain('acme.example')
  })

  it('asks for a domain first', async () => {
    const wrapper = await mountCard({ activeDomains: [] })

    expect(byTestId(wrapper, 'state').text()).toBe('Waits for a domain')
    expect(byTestId(wrapper, 'domains').text()).toContain('verified domain')
  })

  it('saves the three values and forgets them', async () => {
    const wrapper = await mountCard({ provider: null })
    const inputs = wrapper.findAll('form input')

    await inputs[0]!.setValue('https://acme.okta.com')
    await inputs[1]!.setValue('client-1')
    await inputs[2]!.setValue('secret-1')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(PATH, 'PUT', {
      issuer: 'https://acme.okta.com',
      clientId: 'client-1',
      clientSecret: 'secret-1',
    })
    expect((inputs[2]!.element as HTMLInputElement).value).toBe('')
    expect(inputs[2]!.attributes('type')).toBe('password')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('keeps the values when the save failed', async () => {
    const wrapper = await mountCard({ provider: null })
    const inputs = wrapper.findAll('form input')

    for (const input of inputs) {
      await input.setValue('https://acme.okta.com')
    }

    mocks.change.mockRejectedValue(new Error('No'))
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect((inputs[0]!.element as HTMLInputElement).value)
      .toBe('https://acme.okta.com')
  })

  it('deletes the provider', async () => {
    const wrapper = await mountCard()

    await byTestId(wrapper, 'delete').trigger('click')
    await flushPromises()

    expect(mocks.change).toHaveBeenCalledWith(PATH, 'DELETE')
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('is read only for an admin', async () => {
    const wrapper = await mountCard({}, 'admin')

    expect(byTestId(wrapper, 'owner-only').exists()).toBe(true)
    expect(byTestId(wrapper, 'provider').exists()).toBe(true)
    expect(byTestId(wrapper, 'delete').exists()).toBe(false)
    expect(wrapper.find('form').exists()).toBe(false)
  })

  it('says so when it did not load', async () => {
    const wrapper = await mountCard(null)

    expect(wrapper.text()).toContain('The company sign-in did not load.')
  })
})
