import type { OrganizationPolicyPayload } from '#shared/types/organization-policy.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { VueWrapper } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, toValue } from 'vue'
import {
  ORGANIZATION_FEATURE_GROUP_KEYS,
} from '../../../../../shared/utils/organization-features'
import FeaturesPage from '../../../../../app/pages/organizations/[slug]/features.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
  fetch: vi.fn(),
  refreshPolicy: vi.fn(),
  refreshFeatures: vi.fn(),
  success: vi.fn(),
  confirm: vi.fn(),
  error: vi.fn(),
}))

const API_PATH = '/api/v1/organizations/acme/policy'
const GATEWAY_KEY = JSON.stringify({
  source: 'gateway', gatewayId: 'openrouter', modelId: 'vendor/alpha',
})

const policy = ref<OrganizationPolicyPayload | null>(null)
const events = ref<unknown[]>([])
const gatewayModels = ref<{ models: unknown[] } | null>(null)
const keyRows = ref<{ provider: string, hasKey: boolean }[]>([])

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)
mockNuxtImport('useSuccessMessage', () => mocks.success)
mockNuxtImport('useErrorMessage', () => mocks.error)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('withAdminStepUp', () => (change: () => unknown) => change())
mockNuxtImport('useFeatures', () => () => ({
  features: ref(null),
  refreshFeatures: mocks.refreshFeatures,
}))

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
  telemetryHost: null,
}

function buildPolicy(
  overrides: Partial<OrganizationPolicyPayload> = {},
): OrganizationPolicyPayload {
  return {
    features: Object.fromEntries(ORGANIZATION_FEATURE_GROUP_KEYS.map((key) => {
      return [key, 'allowed']
    })) as OrganizationPolicyPayload['features'],
    allowedModels: null,
    hiddenProviders: [],
    highestPrice: null,
    isPaidByOrganization: true,
    blockedFeatures: [],
    ...overrides,
  }
}

async function mountPage(overrides: Partial<OrganizationDetail> = {}) {
  return await mountSuspended(FeaturesPage, {
    props: { organization: { ...organization, ...overrides } },
  })
}

function byTestId(wrapper: VueWrapper, id: string) {
  return wrapper.find(`[data-testid="${id}"]`)
}

function option(wrapper: VueWrapper, key: string) {
  return wrapper.findAll('[data-testid="organization-models-option"]')
    .find(input => input.attributes('data-model-key') === key)
}

enableAutoUnmount(afterEach)

describe('features of an organization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    policy.value = buildPolicy()
    events.value = []
    gatewayModels.value = null
    keyRows.value = [
      { provider: 'openrouter', hasKey: false },
      { provider: 'vercel-gateway', hasKey: false },
      { provider: 'cloudflare-gateway', hasKey: false },
    ]
    mocks.fetch.mockResolvedValue({})
    mocks.lazyFetch.mockImplementation((path: unknown) => {
      const url = String(toValue(path as string))
      const state = {
        pending: ref(false),
        status: ref('success'),
        error: ref(null),
        refresh: vi.fn(),
        execute: vi.fn(),
      }

      if (url === API_PATH) {
        return { ...state, data: policy, refresh: mocks.refreshPolicy }
      }

      if (url === `${API_PATH}/history`) {
        return { ...state, data: ref({ events: events.value }) }
      }

      if (url.startsWith('/api/v1/gateways/')) {
        return {
          ...state,
          data: gatewayModels,
          execute: vi.fn(async () => {
            gatewayModels.value = {
              models: [
                { id: 'vendor/alpha', name: 'Alpha' },
                { id: 'vendor/beta', name: 'Beta' },
              ],
            }
          }),
        }
      }

      return { ...state, data: ref({ keys: keyRows.value }) }
    })
  })

  it('turns a feature off and asks for the new state', async () => {
    mocks.refreshPolicy.mockImplementation(async () => {
      policy.value = buildPolicy({
        features: { ...buildPolicy().features, google: 'off' },
      })
    })

    const wrapper = await mountPage()
    const toggle = byTestId(wrapper, 'organization-feature-toggle-google')

    await toggle.setValue(false)
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/features`, {
      method: 'PUT', body: { feature: 'google', state: 'off' },
    })
    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    expect(mocks.refreshFeatures).toHaveBeenCalledOnce()
    expect(mocks.success).toHaveBeenCalledWith('Google is off for members')
  })

  it('shows the saved state again when the change fails', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const wrapper = await mountPage()
    const toggle = byTestId(wrapper, 'organization-feature-toggle-google')

    await toggle.setValue(false)
    await flushPromises()

    expect((toggle.element as HTMLInputElement).checked).toBe(true)
    expect(mocks.error).toHaveBeenCalledOnce()
    expect(mocks.refreshFeatures).not.toHaveBeenCalled()
  })

  it('offers "on for everyone" only for what is in Labs', async () => {
    const wrapper = await mountPage()
    const research = byTestId(wrapper, 'organization-feature-everyone-research')

    expect(byTestId(wrapper, 'organization-feature-everyone-google').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-feature-everyone-voice-chat')
      .exists()).toBe(false)
    await research.setValue(true)
    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/features`, {
      method: 'PUT', body: { feature: 'research', state: 'on' },
    })
  })

  it('turns off everything that is still on, also what is for everyone',
    async () => {
      policy.value = buildPolicy({
        features: {
          ...buildPolicy().features, google: 'off', research: 'on',
        },
        blockedFeatures: ['memory'],
      })

      const wrapper = await mountPage()

      mocks.confirm.mockResolvedValueOnce(null)
      await byTestId(wrapper, 'organization-features-all-off').trigger('click')
      await flushPromises()
      expect(mocks.fetch).not.toHaveBeenCalled()

      mocks.confirm.mockResolvedValueOnce({ index: 0 })
      await byTestId(wrapper, 'organization-features-all-off').trigger('click')
      await flushPromises()
      expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
        `${API_PATH}/features`,
        {
          method: 'PUT',
          body: {
            feature: ORGANIZATION_FEATURE_GROUP_KEYS.filter((key) => {
              return key !== 'google' && key !== 'memory'
            }),
            state: 'off',
          },
        },
      )
    })

  it('hides one provider, or all of them', async () => {
    policy.value = buildPolicy({ hiddenProviders: ['openai'] })

    const wrapper = await mountPage()
    const openai = byTestId(wrapper, 'organization-provider-toggle-openai')
    const vercel = byTestId(wrapper, 'organization-provider-toggle-vercel')

    expect((openai.element as HTMLInputElement).checked).toBe(false)
    await vercel.setValue(false)
    await flushPromises()
    expect(mocks.fetch).toHaveBeenLastCalledWith(`${API_PATH}/providers`, {
      method: 'PUT', body: { providers: ['vercel-gateway'], isShown: false },
    })

    await byTestId(wrapper, 'organization-providers-all-off').trigger('click')
    await flushPromises()

    const { providers } = mocks.fetch.mock.lastCall![1].body

    expect(providers).toContain('anthropic')
    expect(providers).toContain('openrouter')
    expect(providers).not.toContain('openai')
    expect(byTestId(wrapper, 'organization-providers-none').exists())
      .toBe(false)
  })

  it('saves the highest price and names what it hides', async () => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models-price-high').setValue(true)
    expect(byTestId(wrapper, 'organization-models-price-description').text())
      .toContain('Claude Fable 5.2')
    await byTestId(wrapper, 'organization-models-save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(`${API_PATH}/models`, {
      method: 'PUT', body: { allowedModels: null, highestPrice: '$$$' },
    })
  })

  it('starts a list with what the members see and can empty it', async () => {
    policy.value = buildPolicy({
      hiddenProviders: ['openai'], highestPrice: '$$$',
    })

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models-every').setValue(false)
    expect(byTestId(wrapper, 'organization-models-group-openai').exists())
      .toBe(false)
    await byTestId(wrapper, 'organization-models-group-toggle-anthropic')
      .trigger('click')
    expect((option(wrapper, 'claude-fable-5-2')!
      .element as HTMLInputElement).checked).toBe(false)
    expect((option(wrapper, 'claude-haiku-5-5')!
      .element as HTMLInputElement).checked).toBe(true)

    await byTestId(wrapper, 'organization-models-all-off').trigger('click')
    await option(wrapper, 'claude-haiku-5-5')!.setValue(true)
    expect(byTestId(wrapper, 'organization-models-count').text())
      .toBe('1 model chosen')
  })

  it('starts a list with the price that is picked but not saved', async () => {
    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models-price-low').setValue(true)
    await byTestId(wrapper, 'organization-models-every').setValue(false)
    await byTestId(wrapper, 'organization-models-group-toggle-anthropic')
      .trigger('click')

    expect((option(wrapper, 'claude-opus-5-6')!
      .element as HTMLInputElement).checked).toBe(false)
    expect((option(wrapper, 'claude-haiku-5-5')!
      .element as HTMLInputElement).checked).toBe(true)
  })

  it('keeps the chosen models of a hidden provider without a count',
    async () => {
      policy.value = buildPolicy({
        allowedModels: ['claude-haiku-5-5', 'deepseek-flash'],
        hiddenProviders: ['deepseek'],
      })

      const wrapper = await mountPage()

      expect(byTestId(wrapper, 'organization-models-count').text())
        .toBe('1 model chosen')
      await byTestId(wrapper, 'organization-models-group-toggle-anthropic')
        .trigger('click')
      await option(wrapper, 'claude-opus-5-6')!.setValue(true)
      await byTestId(wrapper, 'organization-models-save').trigger('click')
      await flushPromises()

      expect(mocks.fetch.mock.lastCall![1].body.allowedModels)
        .toContain('deepseek-flash')
    })

  it('locks what the site admin turned off', async () => {
    policy.value = buildPolicy({
      features: { ...buildPolicy().features, research: 'on' },
      blockedFeatures: ['research'],
    })

    const wrapper = await mountPage()
    const toggle = byTestId(wrapper, 'organization-feature-toggle-research')

    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    expect(toggle.attributes('disabled')).toBeDefined()
    expect(byTestId(wrapper, 'organization-feature-everyone-research').exists())
      .toBe(false)
    expect(byTestId(wrapper, 'organization-feature-blocked-research').text())
      .toBe('The site admin turned this off for the organization.')
    expect(byTestId(wrapper, 'organization-feature-blocked-google').exists())
      .toBe(false)
  })

  it('locks it while members can use their own keys', async () => {
    policy.value = buildPolicy({
      features: { ...buildPolicy().features, research: 'on' },
      isPaidByOrganization: false,
    })

    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-features-own-keys').exists())
      .toBe(true)
    expect(byTestId(wrapper, 'organization-feature-everyone-code-execution')
      .attributes('disabled')).toBeDefined()
    expect(byTestId(wrapper, 'organization-feature-everyone-research')
      .attributes('disabled')).toBeUndefined()
  })

  it('chooses models from the full list and saves them at once', async () => {
    const wrapper = await mountPage()

    expect(byTestId(wrapper, 'organization-models-save').exists()).toBe(false)
    await byTestId(wrapper, 'organization-models-every').setValue(false)

    for (const group of ['google', 'openai', 'xai', 'deepseek', 'moonshotai',
      'qwen']) {
      await byTestId(wrapper, `organization-models-group-all-${group}`)
        .setValue(false)
    }

    await byTestId(wrapper, 'organization-models-group-all-anthropic')
      .setValue(false)
    expect(byTestId(wrapper, 'organization-models-count').text())
      .toBe('Choose at least one model.')

    await byTestId(wrapper, 'organization-models-group-toggle-anthropic')
      .trigger('click')
    await option(wrapper, 'claude-haiku-5-5')!.setValue(true)
    expect(byTestId(wrapper, 'organization-models-count').text())
      .toBe('1 model chosen')
    await byTestId(wrapper, 'organization-models-save').trigger('click')
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(`${API_PATH}/models`, {
      method: 'PUT', body: {
        allowedModels: ['claude-haiku-5-5'], highestPrice: null,
      },
    })
  })

  it('keeps a choice that is not saved yet', async () => {
    policy.value = buildPolicy({ allowedModels: ['claude-haiku-5-5'] })
    mocks.refreshPolicy.mockImplementation(async () => {
      policy.value = buildPolicy({ allowedModels: ['claude-haiku-5-5'] })
    })

    const wrapper = await mountPage()
    const countText = () => {
      return byTestId(wrapper, 'organization-models-count').text()
    }

    await byTestId(wrapper, 'organization-models-group-toggle-anthropic')
      .trigger('click')
    await option(wrapper, 'claude-opus-5-6')!.setValue(true)
    await byTestId(wrapper, 'organization-feature-toggle-google')
      .setValue(false)
    await flushPromises()

    expect(mocks.refreshPolicy).toHaveBeenCalledOnce()
    expect(countText()).toBe('2 models chosen')

    mocks.fetch.mockRejectedValue(new Error('No'))
    await byTestId(wrapper, 'organization-models-save').trigger('click')
    await flushPromises()

    expect(mocks.error).toHaveBeenCalledOnce()
    expect(mocks.refreshPolicy).toHaveBeenCalledTimes(2)
    expect(countText()).toBe('2 models chosen')
  })

  it('takes a list that another admin saved meanwhile', async () => {
    policy.value = buildPolicy({ allowedModels: ['claude-haiku-5-5'] })

    const wrapper = await mountPage()

    policy.value = buildPolicy({
      allowedModels: ['claude-haiku-5-5', 'claude-opus-5-6'],
    })
    await flushPromises()

    expect(byTestId(wrapper, 'organization-models-count').text())
      .toBe('2 models chosen')
  })

  it('finds a model by its name and hides the other providers', async () => {
    policy.value = buildPolicy({ allowedModels: ['claude-haiku-5-5'] })

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models').find('input[type="text"]')
      .setValue('haiku')

    expect(byTestId(wrapper, 'organization-models-group-openai').exists())
      .toBe(false)
    expect(option(wrapper, 'claude-haiku-5-5')).toBeDefined()
    expect(option(wrapper, 'claude-opus-5-6')).toBeUndefined()
  })

  it('loads a gateway with the key of the organization', async () => {
    keyRows.value[0]!.hasKey = true
    policy.value = buildPolicy({ allowedModels: ['claude-haiku-5-5'] })

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models-group-toggle-openrouter')
      .trigger('click')
    await flushPromises()
    await option(wrapper, GATEWAY_KEY)!.setValue(true)
    await byTestId(wrapper, 'organization-models-save').trigger('click')
    await flushPromises()

    const call = mocks.lazyFetch.mock.calls.find(([path]) => {
      return path === '/api/v1/gateways/openrouter/models'
    })

    expect(call?.[1].headers).toEqual({ 'x-besidka-space': '3' })
    expect(mocks.fetch).toHaveBeenCalledWith(`${API_PATH}/models`, {
      method: 'PUT',
      body: {
        allowedModels: ['claude-haiku-5-5', GATEWAY_KEY],
        highestPrice: null,
      },
    })
  })

  it('keeps a chosen model of a gateway without a key visible', async () => {
    policy.value = buildPolicy({ allowedModels: [GATEWAY_KEY] })

    const wrapper = await mountPage()

    await byTestId(wrapper, 'organization-models-group-toggle-openrouter')
      .trigger('click')

    expect(option(wrapper, GATEWAY_KEY)).toBeDefined()
    expect(wrapper.text()).toContain('The organization has no key for it')
    expect(byTestId(wrapper, 'organization-models-group-vercel').exists())
      .toBe(false)
  })

  it('tells who changed what', async () => {
    const item = { actorName: 'Ann', createdAt: '2026-12-27T00:00:00.000Z' }

    events.value = [
      {
        ...item,
        id: '6',
        action: 'provider-off',
        models: null,
        feature: null,
        detail: 'vercel-gateway',
      },
      {
        ...item,
        id: '5',
        action: 'price-limited',
        models: null,
        feature: null,
        detail: '$$$',
      },
      { ...item, id: '4', action: 'models-chosen', models: 2, feature: null },
      { ...item, id: '3', action: 'models-all', models: null, feature: null },
      { ...item, id: '2', action: 'feature-on', models: null, feature: 'voice' },
      {
        ...item,
        id: '1',
        action: 'feature-off',
        models: null,
        feature: 'google',
        actorName: null,
      },
    ]

    const text = byTestId(await mountPage(), 'organization-policy-history')
      .text()

    expect(text).toContain('2 models chosen')
    expect(text).toContain('Vercel')
    expect(text).toContain('$$$')
    expect(text).toContain('Every model allowed')
    expect(text).toContain('Voice turned on for everyone')
    expect(text).toContain('Google turned off')
    expect(text).toContain('a deleted account')
  })

  it('locks everything for an admin who lost the feature', async () => {
    const wrapper = await mountPage({ canUse: false })

    expect(byTestId(wrapper, 'organization-feature-toggle-google')
      .attributes('disabled')).toBeDefined()
    expect(byTestId(wrapper, 'organization-models-every')
      .attributes('disabled')).toBeDefined()
  })
})
