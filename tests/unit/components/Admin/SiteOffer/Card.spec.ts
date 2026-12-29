import type { SiteOffer } from '#shared/types/site-offers.d'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { VueWrapper } from '@vue/test-utils'
import { readOfferTools } from '#shared/utils/site-offer-tools'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Card from '../../../../../app/components/Admin/SiteOffer/Card.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  stepUp: vi.fn((change: () => unknown) => change()),
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('withAdminStepUp', () => mocks.stepUp)

const TOOLS = readOfferTools(null)

const LIMITS = {
  personDailyLimit: 0.4,
  networkDailyLimit: 1,
  siteDailyLimit: 2,
  totalLimit: 20,
  minimumAccountAgeDays: null,
}

const OFFER: SiteOffer = {
  id: 7,
  provider: 'anthropic',
  isOpen: false,
  startsOn: null,
  endsOn: null,
  items: [
    { service: 'chat', model: 'claude-haiku-5-5' },
    { service: 'chat', model: 'claude-sonnet-5-6' },
  ],
  tools: TOOLS,
  showsBanner: true,
  ...LIMITS,
}

async function mountCard(
  offer: Partial<SiteOffer> | null,
  payingProviders: SiteKeyProviderId[] = ['anthropic', 'exa', 'openrouter'],
) {
  return await mountSuspended(Card, {
    props: { offer: offer && { ...OFFER, ...offer }, payingProviders },
  })
}

function find(wrapper: VueWrapper, part: string) {
  return wrapper.find(`[data-testid="admin-site-offer-${part}"]`)
}

function isDisabled(wrapper: VueWrapper, part: string): boolean {
  return find(wrapper, part).classes().includes('btn-disabled')
}

enableAutoUnmount(afterEach)

describe('AdminSiteOfferCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.fetch.mockResolvedValue({ models: [] })
  })

  it('opens a closed offer after a fresh code', async () => {
    const wrapper = await mountCard({})

    expect(find(wrapper, 'state').text()).toBe('Closed')
    expect(find(wrapper, 'stop').exists()).toBe(false)
    expect(isDisabled(wrapper, 'save')).toBe(true)

    await find(wrapper, 'open').trigger('click')
    await flushPromises()

    expect(mocks.stepUp).toHaveBeenCalledOnce()
    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/free-access/7/state',
      { method: 'PUT', body: { isOpen: true } },
    )
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('stops an open offer at once, also with changes not saved', async () => {
    const wrapper = await mountCard({ isOpen: true })

    expect(find(wrapper, 'state').text()).toBe('Open')

    await find(wrapper, 'ends-on').setValue('2099-01-31')
    expect(isDisabled(wrapper, 'stop')).toBe(false)

    await find(wrapper, 'stop').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/free-access/7/state',
      { method: 'PUT', body: { isOpen: false } },
    )
  })

  it('saves the order and the dates before the offer can open', async () => {
    const wrapper = await mountCard({})

    await wrapper.find('[aria-label^="Make Claude Sonnet"]').trigger('click')
    await find(wrapper, 'starts-on').setValue('2099-01-10')

    expect(isDisabled(wrapper, 'open')).toBe(true)
    expect(find(wrapper, 'hint').text()).toContain('Save your changes')

    await find(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/admin/free-access/7', {
      method: 'PUT',
      body: {
        startsOn: '2099-01-10',
        endsOn: null,
        items: [
          { service: 'chat', model: 'claude-sonnet-5-6' },
          { service: 'chat', model: 'claude-haiku-5-5' },
        ],
        tools: TOOLS,
        ...LIMITS,
        showsBanner: true,
      },
    })
  })

  it('saves the banner and shows its text', async () => {
    const wrapper = await mountCard({
      startsOn: '2099-01-05', endsOn: '2099-01-31', showsBanner: false,
    })

    expect(find(wrapper, 'banner-text').text()).toBe(
      'Claude Haiku 5.5 and Claude Sonnet 5.6 are free here from Jan 5 to '
      + 'Jan 31, 2099. No key needed. Enjoy!',
    )

    await find(wrapper, 'banner').setValue(true)
    await find(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/free-access/7',
      expect.objectContaining({
        body: expect.objectContaining({ showsBanner: true }),
      }),
    )
  })

  it('saves a switch before the offer can open', async () => {
    const wrapper = await mountCard({})
    const connectors = find(wrapper, 'tool-toggle-connectors')

    expect((connectors.element as HTMLInputElement).checked).toBe(false)

    await connectors.setValue(true)

    expect(isDisabled(wrapper, 'open')).toBe(true)

    await find(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/free-access/7',
      expect.objectContaining({
        body: expect.objectContaining({
          tools: { ...TOOLS, connectors: true },
        }),
      }),
    )

    await connectors.setValue(false)

    expect(isDisabled(wrapper, 'save')).toBe(true)
  })

  it('says why a tool cannot be turned on yet', async () => {
    const wrapper = await mountCard({})

    for (const [tool, reason] of [
      ['web-search', 'highest price'],
      ['image-generation', 'spending limits'],
      ['code-execution', 'provider account of this site'],
    ]) {
      expect(find(wrapper, `tool-toggle-${tool}`).attributes())
        .toHaveProperty('disabled')
      expect(find(wrapper, `tool-locked-${tool}`).text()).toContain(reason)
    }

    expect(find(wrapper, 'tool-locked-connectors').exists()).toBe(false)
  })

  it('takes no limit below the price of one message', async () => {
    const wrapper = await mountCard({})
    const person = find(wrapper, 'limit-personDailyLimit')

    expect(find(wrapper, 'limits-hint').text()).toContain('up to $0.31')
    expect(person.attributes('aria-invalid')).toBe('false')

    await person.setValue('0.30')

    expect(person.attributes('aria-invalid')).toBe('true')
    expect(find(wrapper, 'hint').text()).toContain('from $0.31 to $10,000.00')
    expect(isDisabled(wrapper, 'save')).toBe(true)

    await person.setValue('0.31')

    expect(isDisabled(wrapper, 'save')).toBe(false)
    expect(isDisabled(wrapper, 'open')).toBe(true)
  })

  it('asks for an older account only when the field has a number', async () => {
    const wrapper = await mountCard({ minimumAccountAgeDays: 7 })
    const age = find(wrapper, 'account-age')

    expect((age.element as HTMLInputElement).value).toBe('7')

    for (const wrong of ['0', '1.5', '366']) {
      await age.setValue(wrong)

      expect(age.attributes('aria-invalid')).toBe('true')
      expect(find(wrapper, 'hint').text()).toContain('from 1 to 365')
      expect(isDisabled(wrapper, 'save')).toBe(true)
    }

    await age.setValue('')
    await find(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/admin/free-access/7',
      expect.objectContaining({
        body: expect.objectContaining({ minimumAccountAgeDays: null }),
      }),
    )
  })

  it('refuses a last day before the first one', async () => {
    const wrapper = await mountCard({})

    await find(wrapper, 'starts-on').setValue('2099-01-10')
    await find(wrapper, 'ends-on').setValue('2099-01-09')

    expect(find(wrapper, 'hint').text()).toContain('before the first one')
    expect(isDisabled(wrapper, 'save')).toBe(true)
  })

  it('cannot open an offer that has ended', async () => {
    const wrapper = await mountCard({ endsOn: '2020-01-01' })

    expect(find(wrapper, 'state').text()).toBe('Ended')
    expect(isDisabled(wrapper, 'open')).toBe(true)
  })

  it('warns about a model that can no longer be free', async () => {
    const wrapper = await mountCard({
      items: [{ service: 'chat', model: 'claude-1' }],
    })

    expect(find(wrapper, 'chosen').text()).toContain('is not free')
  })

  it('offers only providers whose key can answer a chat', async () => {
    const wrapper = await mountCard(null)
    const names = find(wrapper, 'provider').findAll('option')
      .map(option => option.text())

    expect(names).toEqual(['Choose a provider', 'Anthropic', 'OpenRouter'])
  })

  it('asks for a key when no key of the site can pay', async () => {
    const wrapper = await mountCard(null, ['exa'])

    expect(find(wrapper, 'provider').exists()).toBe(false)
    expect(wrapper.text()).toContain('Add a key on the Site keys page first')
  })

  it('saves a new offer with the models that were picked', async () => {
    const wrapper = await mountCard(null)

    await find(wrapper, 'provider').setValue('anthropic')
    expect(isDisabled(wrapper, 'save')).toBe(true)

    const row = wrapper.findAll('li label')
      .find(label => label.text().includes('Haiku 5.5'))

    await row!.find('input').setValue(true)
    expect(find(wrapper, 'hint').text()).toContain('all four spending limits')
    expect(isDisabled(wrapper, 'save')).toBe(true)

    await find(wrapper, 'limit-totalLimit').setValue('10')
    await find(wrapper, 'save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith('/api/v1/admin/free-access', {
      method: 'POST',
      body: {
        provider: 'anthropic',
        startsOn: null,
        endsOn: null,
        items: [{ service: 'chat', model: 'claude-haiku-5-5' }],
        tools: TOOLS,
        personDailyLimit: 0.05,
        networkDailyLimit: 0.5,
        siteDailyLimit: 2,
        totalLimit: 10,
        minimumAccountAgeDays: null,
        showsBanner: true,
      },
    })
  })

  it('says when another open offer keeps a model free', async () => {
    const wrapper = await mountSuspended(Card, {
      props: {
        offer: { ...OFFER, isOpen: true },
        payingProviders: ['anthropic'],
        freeElsewhere: ['claude-sonnet-5-6'],
      },
    })
    const rows = find(wrapper, 'chosen').findAll('li').map(row => row.text())

    expect(rows[0]).not.toContain('Another open offer')
    expect(rows[1]).toContain('Another open offer makes it free too')
  })

  it('warns about a model that always reasons on High', async () => {
    mocks.fetch.mockResolvedValue({
      models: [{
        id: 'deep/thinker',
        name: 'Thinker',
        inputPrice: '$1.00',
        outputPrice: '$2.00',
        priceTier: '$',
        isAlwaysHighReasoning: true,
      }],
    })

    const wrapper = await mountCard({
      provider: 'openrouter',
      items: [{ service: 'chat', model: 'deep/thinker' }],
    })

    await flushPromises()

    expect(find(wrapper, 'chosen').text()).toContain('always reasons on High')

    await find(wrapper, 'tool-toggle-high-reasoning').setValue(true)

    expect(find(wrapper, 'chosen').text()).not.toContain('always reasons')
  })

  it('loads the models of a gateway through the key of the site', async () => {
    mocks.fetch.mockResolvedValue({
      models: [{
        id: 'openai/gpt-5',
        name: 'GPT-5',
        inputPrice: '$1.25',
        outputPrice: '$10.00',
        priceTier: '$$',
      }],
    })

    const wrapper = await mountCard({
      provider: 'openrouter',
      items: [{ service: 'chat', model: 'openai/gpt-5' }],
    })

    await flushPromises()

    expect(mocks.fetch)
      .toHaveBeenCalledWith('/api/v1/admin/free-access/models/openrouter')
    expect(find(wrapper, 'chosen').text()).toContain('$1.25 input')
    expect(wrapper.text()).toContain('A gateway model is never the default')
  })
})
