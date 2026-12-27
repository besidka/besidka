import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import CompanyPage from '../../../../app/pages/(auth)/signin-company.vue'
import { withRouteDefaults } from '../../../setup/helpers/mock-route'

const mocks = vi.hoisted(() => ({
  useFetch: vi.fn(),
  start: vi.fn(),
}))
const mockRoute = reactive<{
  query: Record<string, unknown>
  params: Record<string, unknown>
  path: string
}>({ query: {}, params: {}, path: '/signin/company' })

mockNuxtImport('useFetch', () => mocks.useFetch)
mockNuxtImport('startCompanySignIn', () => mocks.start)
mockNuxtImport('useRoute', () => () => withRouteDefaults(mockRoute))

async function mountPage(query: Record<string, unknown> = {}) {
  mockRoute.query = query

  return await mountSuspended(CompanyPage)
}

describe('the page of company sign-in', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useFetch.mockReturnValue({ data: ref({ isAvailable: true }) })
  })

  it('tells what happens before the person goes on', async () => {
    const wrapper = await mountPage()
    const text = wrapper.text().replace(/\s+/g, ' ')

    expect(text).toContain('adds you to the organization of your company')
    expect(text).toContain('By continuing with your company account')
    expect(wrapper.find('[data-testid="organization-visibility"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="company-sign-in-problem"]').exists())
      .toBe(false)
  })

  it('starts with the address and the next page', async () => {
    const wrapper = await mountPage({ next: '/organizations/join' })

    await wrapper.find('input').setValue(' ada@acme.example ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.start).toHaveBeenCalledWith({
      email: 'ada@acme.example', callbackURL: '/organizations/join',
    })
  })

  it('does not start without an address', async () => {
    const wrapper = await mountPage()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('tells why the person came back', async () => {
    const wrapper = await mountPage({
      error: 'company_account_exists', error_description: 'Call us',
    })
    const problem = wrapper.find('[data-testid="company-sign-in-problem"]')

    expect(problem.text()).toContain('You already have a Besidka account')
    expect(wrapper.text()).not.toContain('Call us')
  })
})
