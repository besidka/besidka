import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { ModelSelection } from '#shared/types/model-selection.d'
import { useFeatures } from '#imports'
import { computed, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import ModelsTrigger from '../../../../app/components/ChatInput/ModelsTrigger.vue'
import { useSpaceId } from '../../../../app/composables/space'
import { toAllowedModelKey } from '../../../../shared/utils/allowed-models'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getModelName: vi.fn(),
  getProviders: vi.fn(),
  onClickOutside: vi.fn(),
  useDevice: vi.fn(),
  useUserModel: vi.fn(),
  useUserSetting: vi.fn(),
  useUserKeys: vi.fn(),
  useGatewayCatalog: vi.fn(),
  toggleFavoriteModel: vi.fn(),
  toggleFavoriteGatewayModel: vi.fn(),
  getFavoriteGatewayModels: vi.fn(),
  refreshGatewayCatalog: vi.fn(),
  refreshUserKeys: vi.fn(),
}))

mockNuxtImport('getModel', () => mocks.getModel)
mockNuxtImport('getModelName', () => mocks.getModelName)
mockNuxtImport('getProviders', () => mocks.getProviders)
mockNuxtImport('onClickOutside', () => mocks.onClickOutside)
mockNuxtImport('useDevice', () => mocks.useDevice)
mockNuxtImport('useUserModel', () => mocks.useUserModel)
mockNuxtImport('useUserSetting', () => mocks.useUserSetting)
mockNuxtImport('useUserKeys', () => mocks.useUserKeys)
mockNuxtImport('useGatewayCatalog', () => mocks.useGatewayCatalog)

mockNuxtImport('useMediaQuery', () => {
  return () => isPopoverLayout
})

const isPopoverLayout = shallowRef<boolean>(true)

const keyedProviderIds = shallowRef<string[]>([])
const areModelKeysOff = shallowRef<boolean>(false)

function createSelectionMock(modelId: string) {
  const selection = shallowRef<ModelSelection>({
    source: 'provider',
    modelId,
  })
  const userModel = computed<string>({
    get() {
      return selection.value.modelId
    },
    set(value) {
      selection.value = { source: 'provider', modelId: value }
    },
  })

  return { selection, userModel }
}

const baseModel = {
  contextLength: 32_768,
  maxOutputTokens: 32_768,
  priceTier: '$$',
  price: {
    tokens: 1,
    input: '$0.30',
    output: '$30.00',
  },
  modalities: {
    input: ['text'],
    output: ['text'],
  },
  tools: [],
  toolCall: false,
  reasoning: false,
}

const openAiModel = {
  ...baseModel,
  id: 'openai-model',
  name: 'OpenAI model',
  description: 'Needs an OpenAI key',
}

const googleModel = {
  ...baseModel,
  id: 'google-model',
  name: 'Google model',
  description: 'Needs a Google key',
}

function mountPicker() {
  return mountSuspended(ModelsTrigger, {
    props: {
      isWebSearchEnabled: false,
      isImageGenerationEnabled: false,
      isReasoningEnabled: false,
    },
    global: {
      stubs: {
        ClientOnly: {
          template: '<slot />',
        },
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  })
}

async function openPicker() {
  const wrapper = await mountPicker()

  await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
  await flushPromises()

  return wrapper
}

function stubAnimationFrame() {
  let frameId = 0

  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frameId += 1
    queueMicrotask(() => {
      callback(performance.now())
    })

    return frameId
  })
}

describe('ChatInput/ModelsTrigger no-key gating', () => {
  beforeEach(() => {
    stubAnimationFrame()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    keyedProviderIds.value = ['google']
    areModelKeysOff.value = false
    useSpaceId().value = null

    mocks.getModel.mockReturnValue({ provider: { id: 'google' } })
    mocks.getModelName.mockReturnValue('Google model')
    mocks.getProviders.mockReturnValue({
      providers: [
        { id: 'openai', name: 'OpenAI', models: [openAiModel] },
        { id: 'google', name: 'Google AI Studio', models: [googleModel] },
      ],
    })
    mocks.useDevice.mockReturnValue({
      isIos: false,
      isAndroid: false,
      isDesktop: true,
    })
    mocks.useUserModel.mockReturnValue(createSelectionMock('google-model'))
    mocks.getFavoriteGatewayModels.mockReturnValue([])
    mocks.useUserSetting.mockReturnValue({
      favoriteModels: shallowRef<string[]>([]),
      favoriteGatewayModels: shallowRef({}),
      getFavoriteGatewayModels: mocks.getFavoriteGatewayModels,
      toggleFavoriteModel: mocks.toggleFavoriteModel,
      toggleFavoriteGatewayModel: mocks.toggleFavoriteGatewayModel,
    })
    mocks.useUserKeys.mockReturnValue({
      pending: shallowRef(false),
      error: shallowRef(null),
      hasKey: vi.fn(),
      hasKeyForProvider: (providerOrGatewayId: string) => {
        return keyedProviderIds.value.includes(providerOrGatewayId)
      },
      hasAnyKey: computed(() => keyedProviderIds.value.length > 0),
      areModelKeysOff,
      savedKeyProviderIds: keyedProviderIds,
      isMemberKeyAllowed: shallowRef(false),
      getSpaceKeyOwner: () => null,
      isPaidByOrganization: () => false,
      refresh: mocks.refreshUserKeys,
    })
    mocks.useGatewayCatalog.mockReset()
    mocks.useGatewayCatalog.mockReturnValue({
      models: shallowRef([]),
      pending: shallowRef(false),
      error: shallowRef(null),
      refresh: mocks.refreshGatewayCatalog,
    })
  })

  describe('provider rows', () => {
    it('marks a model non-selectable when its provider has no key', async () => {
      const wrapper = await openPicker()
      const row = wrapper.get('#model-option-openai-model')

      expect(row.attributes('aria-disabled')).toBe('true')
      expect(row.find('[data-testid="model-key-required"]').exists()).toBe(true)
      expect(wrapper.find('button[aria-label="Choose OpenAI model"]').exists())
        .toBe(false)
    })

    it('leaves a model selectable when its provider has a key', async () => {
      const wrapper = await openPicker()
      const row = wrapper.get('#model-option-google-model')

      expect(row.attributes('aria-disabled')).toBeUndefined()
      expect(row.find('[data-testid="model-key-required"]').exists())
        .toBe(false)
      expect(wrapper.find('button[aria-label="Choose Google model"]').exists())
        .toBe(true)
    })

    it('leaves a model that the site pays for selectable', async () => {
      const { features } = useFeatures()

      features.value = {
        freeModels: { chat: ['openai-model'] },
      } as unknown as ClientFeaturesPayload

      const wrapper = await openPicker()
      const row = wrapper.get('#model-option-openai-model')

      expect(row.attributes('aria-disabled')).toBeUndefined()
      expect(wrapper.find('button[aria-label="Choose OpenAI model"]').exists())
        .toBe(true)

      features.value = null
      await wrapper.vm.$nextTick()

      expect(row.attributes('aria-disabled')).toBe('true')
    })

    it('ignores a click on a keyless row instead of selecting it', async () => {
      const selectionMock = createSelectionMock('google-model')

      mocks.useUserModel.mockReturnValue(selectionMock)

      const wrapper = await openPicker()

      await wrapper.get('#model-option-openai-model div').trigger('click')

      expect(selectionMock.selection.value).toEqual({
        source: 'provider',
        modelId: 'google-model',
      })
      expect(wrapper.find('[data-testid="models-picker-panel"]').exists())
        .toBe(true)
    })

    it('explains the missing key and links to the keys page in the detail card', async () => {
      const wrapper = await openPicker()

      await wrapper
        .get('#model-option-openai-model [data-testid="model-info-trigger"]')
        .trigger('click')

      const notice = wrapper.get('[data-testid="model-detail-key-notice"]')

      expect(notice.text()).toContain('OpenAI')
      expect(
        notice.get('[data-testid="model-detail-key-link"]').attributes('href'),
      ).toBe('/profile/keys')
    })

    it('enables the rows live once the key lands, without a remount', async () => {
      keyedProviderIds.value = []

      const wrapper = await openPicker()

      expect(wrapper.get('#model-option-openai-model')
        .attributes('aria-disabled')).toBe('true')

      keyedProviderIds.value = ['openai']
      await wrapper.vm.$nextTick()

      expect(wrapper.get('#model-option-openai-model')
        .attributes('aria-disabled')).toBeUndefined()
      expect(wrapper.find('button[aria-label="Choose OpenAI model"]').exists())
        .toBe(true)
    })
  })

  describe('keyboard navigation', () => {
    it('opens with the highlight past the keyless rows', async () => {
      const wrapper = await openPicker()

      expect(
        wrapper.get('[data-testid="models-picker-search"]')
          .attributes('aria-activedescendant'),
      ).toBe('model-option-google-model')
    })

    it('never lands the highlight on a keyless row while arrowing', async () => {
      const wrapper = await openPicker()
      const search = wrapper.get('[data-testid="models-picker-search"]')

      await search.trigger('keydown', { key: 'ArrowDown' })
      expect(search.attributes('aria-activedescendant'))
        .toBe('model-option-google-model')

      await search.trigger('keydown', { key: 'ArrowUp' })
      expect(search.attributes('aria-activedescendant'))
        .toBe('model-option-google-model')

      await search.trigger('keydown', { key: 'Home' })
      expect(search.attributes('aria-activedescendant'))
        .toBe('model-option-google-model')
    })

    it('chooses the first model that has a key when Enter is pressed', async () => {
      const selectionMock = createSelectionMock('other-model')

      mocks.useUserModel.mockReturnValue(selectionMock)

      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-search"]')
        .trigger('keydown', { key: 'Enter' })

      expect(selectionMock.selection.value).toEqual({
        source: 'provider',
        modelId: 'google-model',
      })
    })
  })

  describe('provider rail', () => {
    it('flags the keyless providers only', async () => {
      const wrapper = await openPicker()

      expect(
        wrapper.find('[data-testid="models-picker-rail-openai-keyless"]')
          .exists(),
      ).toBe(true)
      expect(
        wrapper.find('[data-testid="models-picker-rail-google-keyless"]')
          .exists(),
      ).toBe(false)
      expect(
        wrapper.get('[data-testid="models-picker-rail-openai"]')
          .attributes('aria-label'),
      ).toContain('API key required')
    })
  })

  describe('zero-key account', () => {
    it('calls out that nothing works yet and links to the keys page', async () => {
      keyedProviderIds.value = []

      const wrapper = await openPicker()
      const banner = wrapper.get('[data-testid="models-picker-key-banner"]')

      expect(banner.text()).toContain('No API keys yet')
      expect(banner.classes()).toContain('rounded-t-2xl')
      expect(
        banner.get('[data-testid="models-picker-key-banner-link"]')
          .attributes('href'),
      ).toBe('/profile/keys')
    })

    it.each([
      {
        role: 'owner',
        advice: 'Turn one on for all members.',
        href: '/organizations/acme/features',
      },
      {
        role: 'member',
        advice: 'Ask an owner or admin to turn one on.',
        href: undefined,
      },
    ])('tells the $role that the providers with a key are off', async ({
      role,
      advice,
      href,
    }) => {
      keyedProviderIds.value = []
      areModelKeysOff.value = true
      useSpaceId().value = '3'
      useFeatures().features.value = {
        spaces: [{
          id: '3',
          name: 'Acme',
          slug: 'acme',
          role,
          activeFeatures: {},
          offFeatures: [],
          blockedFeatures: [],
          allowedModels: null,
          hiddenProviders: ['google', 'openai'],
          highestPrice: '$',
        }],
      } as unknown as ClientFeaturesPayload

      const wrapper = await openPicker()
      const banner = wrapper.get('[data-testid="models-picker-off-banner"]')
      const link = banner.find('[data-testid="models-picker-off-banner-link"]')

      expect(banner.text()).toContain('Every provider with a key is off')
      expect(banner.text()).toContain(advice)
      expect(link.exists()).toBe(href !== undefined)

      if (href) {
        expect(link.attributes('href')).toBe(href)
      }

      expect(wrapper.text()).not.toContain('No API keys yet')
      expect(wrapper.get('[data-testid="current-model-trigger"]').text())
        .toBe('No models')
    })

    it.each([
      { hiddenProviders: ['google', 'openai'], label: 'Choose a model' },
      {
        hiddenProviders: ['google', 'openai', 'openrouter'],
        label: 'No models',
      },
    ])('says "$label" when no provider is left', async ({
      hiddenProviders,
      label,
    }) => {
      keyedProviderIds.value = ['openrouter']
      useSpaceId().value = '3'
      useFeatures().features.value = {
        spaces: [{
          id: '3',
          name: 'Acme',
          slug: 'acme',
          role: 'member',
          activeFeatures: {},
          offFeatures: [],
          blockedFeatures: [],
          allowedModels: null,
          hiddenProviders,
          highestPrice: null,
        }],
      } as unknown as ClientFeaturesPayload

      const wrapper = await mountPicker()

      expect(wrapper.get('[data-testid="current-model-trigger"]').text())
        .toBe(label)
    })

    it('stays hidden as soon as any key exists', async () => {
      const wrapper = await openPicker()

      expect(wrapper.find('[data-testid="models-picker-key-banner"]').exists())
        .toBe(false)
    })

    it('deep-links to the selected provider card', async () => {
      keyedProviderIds.value = []

      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-rail-openai"]')
        .trigger('click')

      expect(
        wrapper.get('[data-testid="models-picker-key-banner-link"]')
          .attributes('href'),
      ).toBe('/profile/keys?provider=openai')
      expect(
        wrapper.find('[data-testid="models-picker-provider-key-banner"]')
          .exists(),
      ).toBe(false)
    })
  })

  describe('selected provider without a key', () => {
    it('shows the warning banner with the provider deep link', async () => {
      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-rail-openai"]')
        .trigger('click')

      const banner = wrapper
        .get('[data-testid="models-picker-provider-key-banner"]')

      expect(banner.text()).toContain('No OpenAI key yet')
      expect(banner.text()).toContain('Add one to use these models.')
      expect(banner.classes()).toContain('bg-warning/10')
      expect(
        banner.get('[data-testid="models-picker-provider-key-banner-link"]')
          .attributes('href'),
      ).toBe('/profile/keys?provider=openai')
    })

    it('uses the short provider name from the provider meta', async () => {
      keyedProviderIds.value = ['openai']

      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-rail-google"]')
        .trigger('click')

      expect(
        wrapper.get('[data-testid="models-picker-provider-key-banner"]')
          .text(),
      ).toContain('No Google key yet')
    })

    it('stays hidden on the all-models view', async () => {
      const wrapper = await openPicker()

      expect(
        wrapper.find('[data-testid="models-picker-provider-key-banner"]')
          .exists(),
      ).toBe(false)
    })

    it('stays hidden when the selected provider has a key', async () => {
      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-rail-google"]')
        .trigger('click')

      expect(
        wrapper.find('[data-testid="models-picker-provider-key-banner"]')
          .exists(),
      ).toBe(false)
    })

    it('disappears when the provider is deselected', async () => {
      const wrapper = await openPicker()
      const rail = wrapper.get('[data-testid="models-picker-rail-openai"]')

      await rail.trigger('click')
      await rail.trigger('click')

      expect(
        wrapper.find('[data-testid="models-picker-provider-key-banner"]')
          .exists(),
      ).toBe(false)
    })
  })

  describe('gateway mode', () => {
    it('prompts for the gateway key instead of fetching a catalog to disable', async () => {
      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      const banner = wrapper
        .get('[data-testid="models-picker-gateway-key-banner"]')
      const prompt = wrapper.get('[data-testid="models-picker-key-prompt"]')

      expect(banner.text()).toContain('Vercel AI Gateway needs a key')
      expect(banner.classes()).toContain('bg-warning/10')
      expect(
        banner.get('[data-testid="models-picker-gateway-key-banner-link"]')
          .attributes('href'),
      ).toBe('/profile/keys?provider=vercel')
      expect(prompt.text()).toContain('Add your Vercel AI Gateway key')
      expect(
        prompt.find('[data-testid="models-picker-key-prompt-link"]').exists(),
      ).toBe(false)
      expect(mocks.useGatewayCatalog).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="gateway-models-loading"]').exists())
        .toBe(false)
    })

    it('deep-links the banner to the active gateway', async () => {
      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
        .trigger('click')

      expect(
        wrapper
          .get('[data-testid="models-picker-gateway-key-banner-link"]')
          .attributes('href'),
      ).toBe('/profile/keys?provider=openrouter')
    })

    it('hides the gateway banner once the gateway key exists', async () => {
      keyedProviderIds.value = ['google', 'vercel']

      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(
        wrapper.find('[data-testid="models-picker-gateway-key-banner"]')
          .exists(),
      ).toBe(false)
    })

    it('drops the search and filter controls with no catalog to search', async () => {
      const wrapper = await openPicker()

      expect(wrapper.find('[data-testid="models-picker-search"]').exists())
        .toBe(true)

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="models-picker-search-row"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-search"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-filter-trigger"]')
        .exists()).toBe(false)
      expect(wrapper.find(
        '[data-testid="models-picker-gateway-provider-rail"]',
      ).exists()).toBe(false)
    })

    it('brings the search back on the way out of a keyless gateway', async () => {
      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-gateway-exit"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="models-picker-search"]').exists())
        .toBe(true)
    })

    it('loads the catalog once the gateway key exists', async () => {
      keyedProviderIds.value = ['google', 'vercel']

      const wrapper = await openPicker()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="models-picker-key-prompt"]').exists())
        .toBe(false)
      expect(mocks.useGatewayCatalog).toHaveBeenCalled()
    })

    it('flags the keyless gateways on the rail', async () => {
      keyedProviderIds.value = ['vercel']

      const wrapper = await openPicker()

      expect(
        wrapper
          .find('[data-testid="models-picker-gateway-vercel-keyless"]')
          .exists(),
      ).toBe(false)
      expect(
        wrapper
          .find('[data-testid="models-picker-gateway-openrouter-keyless"]')
          .exists(),
      ).toBe(true)
      expect(
        wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
          .attributes('aria-label'),
      ).toContain('API key required')
    })
  })

  describe('fail-open contract', () => {
    it('gates nothing while key presence is still unknown', async () => {
      mocks.useUserKeys.mockReturnValue({
        pending: shallowRef(true),
        error: shallowRef(null),
        hasKey: vi.fn(),
        hasKeyForProvider: () => true,
        hasAnyKey: computed(() => true),
        areModelKeysOff,
        refresh: mocks.refreshUserKeys,
      })

      const wrapper = await openPicker()

      expect(wrapper.findAll('[data-testid="model-key-required"]'))
        .toHaveLength(0)
      expect(wrapper.find('[data-testid="models-picker-key-banner"]').exists())
        .toBe(false)
      expect(wrapper.find('button[aria-label="Choose OpenAI model"]').exists())
        .toBe(true)
    })
  })

  describe('free models of the site', () => {
    const gatewayKey = toAllowedModelKey({
      gatewayId: 'openrouter', modelId: 'acme/free',
    })

    function setFreeModels(lists: Partial<ClientFeaturesPayload>) {
      useFeatures().features.value = lists as ClientFeaturesPayload
    }

    beforeEach(() => {
      keyedProviderIds.value = []
      mocks.getModel.mockImplementation((modelId: string) => ({
        provider: { id: modelId.split('-')[0] },
      }))
    })

    afterEach(() => {
      useFeatures().features.value = null
    })

    it('marks them, says who pays and does not ask for a key', async () => {
      setFreeModels({
        freeModels: { chat: ['openai-model'] },
        freeModelEndDates: { chat: { 'openai-model': '2099-01-31' } },
      })

      const wrapper = await openPicker()
      const mark = wrapper
        .get('#model-option-openai-model [data-testid="model-free-use"]')
      const banner = wrapper.get('[data-testid="models-picker-free-banner"]')

      expect(mark.get('.sr-only').text())
        .toBe('Besidka pays for it until January 31, 2099')
      expect(wrapper.find('button[aria-label="Choose OpenAI model, free"]')
        .exists()).toBe(true)
      expect(wrapper.find('#model-option-google-model '
        + '[data-testid="model-free-use"]').exists()).toBe(false)
      expect(banner.text()).toContain('Free models are ready')
      expect(wrapper.find('[data-testid="models-picker-key-banner"]').exists())
        .toBe(false)
      expect(wrapper.get('[data-testid="models-picker-rail-openai-free"]')
        .text()).toBe('1')
    })

    it('loses the mark once an own key pays', async () => {
      setFreeModels({ freeModels: { chat: ['openai-model'] } })
      keyedProviderIds.value = ['openai']

      const wrapper = await openPicker()

      expect(wrapper.find('[data-testid="model-free-use"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-free-banner"]').exists())
        .toBe(false)
    })

    it('says that the limit of today is used up', async () => {
      setFreeModels({
        freeModels: {}, usedUpFreeModels: { chat: ['openai-model'] },
      })

      const wrapper = await openPicker()

      expect(wrapper.get('[data-testid="model-free-use"]').text())
        .toContain('Used up today')
      expect(wrapper.get('[data-testid="models-picker-free-banner"]').text())
        .toContain('Free use is over for today')
      expect(wrapper.find('[data-testid="models-picker-rail-openai-free"]')
        .exists()).toBe(false)
    })

    it('shows only the free models of a gateway without a key', async () => {
      const selectionMock = createSelectionMock('openai-model')

      setFreeModels({ freeModels: { chat: [gatewayKey] } })
      mocks.useUserModel.mockReturnValue(selectionMock)
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef(['acme/free', 'acme/paid'].map((id) => {
          return {
            id,
            name: id,
            pricing: { input: '0.000001', output: '0.000002' },
            modalities: { input: ['text'], output: ['text'] },
            supportedParameters: [],
          }
        })),
        pending: shallowRef(false),
        error: shallowRef(null),
        refresh: mocks.refreshGatewayCatalog,
      })

      const wrapper = await openPicker()

      expect(wrapper.find('[data-testid="models-picker-gateway-openrouter-free"]')
        .exists()).toBe(true)

      await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
        .trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="models-picker-free-banner"]').text())
        .toContain('These models are free')
      expect(wrapper.find('button[aria-label="Choose acme/paid"]').exists())
        .toBe(false)

      await wrapper.get('button[aria-label="Choose acme/free, free"]')
        .trigger('click')

      expect(selectionMock.selection.value).toEqual({
        source: 'gateway', gatewayId: 'openrouter', modelId: 'acme/free',
      })
    })
  })
})
