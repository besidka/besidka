import type { ModelSelection } from '#shared/types/model-selection.d'
import { computed, nextTick, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import ModelsTrigger from '../../../../app/components/ChatInput/ModelsTrigger.vue'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getModelName: vi.fn(),
  getProviders: vi.fn(),
  onClickOutside: vi.fn(),
  useDevice: vi.fn(),
  useUserModel: vi.fn(),
  useUserSetting: vi.fn(),
  useGatewayCatalog: vi.fn(),
  toggleFavoriteModel: vi.fn(),
  toggleFavoriteGatewayModel: vi.fn(),
  getFavoriteGatewayModels: vi.fn(),
  refreshGatewayCatalog: vi.fn(),
  requestPersistence: vi.fn(),
}))

mockNuxtImport('getModel', () => mocks.getModel)
mockNuxtImport('getModelName', () => mocks.getModelName)
mockNuxtImport('getProviders', () => mocks.getProviders)
mockNuxtImport('onClickOutside', () => mocks.onClickOutside)
mockNuxtImport('useDevice', () => mocks.useDevice)
mockNuxtImport('useUserModel', () => mocks.useUserModel)
mockNuxtImport('useUserSetting', () => mocks.useUserSetting)
mockNuxtImport('useGatewayCatalog', () => mocks.useGatewayCatalog)
mockNuxtImport('requestPersistence', () => mocks.requestPersistence)

mockNuxtImport('useMediaQuery', () => {
  return () => isPopoverLayout
})

const isPopoverLayout = shallowRef<boolean>(true)

/**
 * Mirrors the real composable's writable-computed bridge so assertions can
 * keep reading `userModel` as a plain string while the component writes
 * through the richer `selection`.
 */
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

const imageModel = {
  id: 'image-model',
  name: 'Image model',
  description: 'Creates images',
  contextLength: 32_768,
  maxOutputTokens: 32_768,
  priceTier: '$$',
  price: {
    tokens: 1,
    input: '$0.30',
    output: '$30.00',
    display: '$0.039 / image',
  },
  modalities: {
    input: ['text'],
    output: ['image'],
  },
  tools: ['image_generation'],
  toolCall: false,
  reasoning: false,
}

const legacyModel = {
  ...imageModel,
  id: 'legacy-model',
  name: 'Legacy model',
  description: 'Retired upstream',
  tools: [],
  status: 'deprecated',
}

const secondModel = {
  ...imageModel,
  id: 'second-model',
  name: 'Second model',
  description: 'Also selectable',
}

function useLegacyCatalog() {
  mocks.getProviders.mockReturnValue({
    providers: [{
      id: 'google',
      name: 'Google AI Studio',
      models: [imageModel, secondModel, legacyModel],
    }],
  })
}

function mountPicker() {
  return mountSuspended(ModelsTrigger, {
    props: {
      isWebSearchEnabled: false,
      isImageGenerationEnabled: true,
      isReasoningEnabled: false,
    },
    global: {
      stubs: {
        ClientOnly: {
          template: '<slot />',
        },
      },
    },
  })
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

describe('ChatInput/ModelsTrigger', () => {
  beforeEach(() => {
    stubAnimationFrame()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    mocks.getModel.mockReturnValue({
      provider: { id: 'google' },
    })
    mocks.getModelName.mockReturnValue('Image model')
    mocks.getProviders.mockReturnValue({
      providers: [{
        id: 'google',
        name: 'Google AI Studio',
        models: [imageModel],
      }],
    })
    mocks.useDevice.mockReturnValue({
      isIos: false,
      isAndroid: false,
      isDesktop: true,
    })
    mocks.useUserModel.mockReturnValue(createSelectionMock('image-model'))
    mocks.getFavoriteGatewayModels.mockReturnValue([])
    mocks.useUserSetting.mockReturnValue({
      favoriteModels: shallowRef<string[]>([]),
      favoriteGatewayModels: shallowRef({}),
      getFavoriteGatewayModels: mocks.getFavoriteGatewayModels,
      toggleFavoriteModel: mocks.toggleFavoriteModel,
      toggleFavoriteGatewayModel: mocks.toggleFavoriteGatewayModel,
    })
    mocks.useGatewayCatalog.mockReturnValue({
      models: shallowRef([]),
      pending: shallowRef(false),
      error: shallowRef(null),
      refresh: mocks.refreshGatewayCatalog,
    })
  })

  it('keeps image capability in the list but not the selected model trigger', async () => {
    const wrapper = await mountPicker()
    const selectedModel = wrapper.get(
      '[data-testid="current-model-trigger"]',
    )

    expect(selectedModel.text()).toContain('Image model')
    expect(selectedModel.find(
      '[data-testid="model-image-generation-capability"]',
    ).exists()).toBe(false)
    expect(wrapper.find('[data-testid="models-picker-panel"]').exists())
      .toBe(false)

    await selectedModel.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="models-picker-panel"]').exists())
      .toBe(true)
    expect(wrapper.findAll(
      '[data-testid="model-image-generation-capability"]',
    )).toHaveLength(1)
  })

  it('opens the popover with a skeleton until the list has rendered',
    async () => {
      const wrapper = await mountPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      trigger.element.click()
      await nextTick()

      expect(wrapper.find('[data-testid="models-picker-skeleton"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="models-picker-results"]').exists())
        .toBe(false)

      await flushPromises()

      expect(wrapper.find('[data-testid="models-picker-skeleton"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-results"]').exists())
        .toBe(true)

      await trigger.trigger('click')
      trigger.element.click()
      await nextTick()

      expect(wrapper.find('[data-testid="models-picker-skeleton"]').exists())
        .toBe(false)
    })

  it('gives the popover more height in a low window', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')

    const heightClass = wrapper.get('[data-testid="models-picker-panel"]')
      .classes()
      .find(name => name.startsWith('[--models-popover-height:'))

    expect(heightClass).toContain('max(60dvh,')
    expect(heightClass).toContain('min(24rem,')

    wrapper.unmount()
  })

  it('opens from the open-model-picker hook and stays open on a repeat',
    async () => {
      const wrapper = await mountPicker()
      const nuxtApp = useNuxtApp()

      expect(wrapper.find('[data-testid="models-picker-panel"]').exists())
        .toBe(false)

      await nuxtApp.callHook('chat-input:open-model-picker')
      await flushPromises()

      expect(wrapper.find('[data-testid="models-picker-panel"]').exists())
        .toBe(true)
      expect(wrapper.get('[data-testid="current-model-trigger"]')
        .attributes('aria-expanded')).toBe('true')

      await nuxtApp.callHook('chat-input:open-model-picker')
      await flushPromises()

      expect(wrapper.get('[data-testid="current-model-trigger"]')
        .attributes('aria-expanded')).toBe('true')
    })

  it('shows only the image generation icon for a purpose-built image model', async () => {
    mocks.getProviders.mockReturnValue({
      providers: [{
        id: 'google',
        name: 'Google AI Studio',
        models: [{
          ...imageModel,
          tools: [],
          imageGeneration: {
            controllerModel: 'controller-model',
          },
        }],
      }],
    })

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    const modelButton = wrapper.get('button[aria-label="Choose Image model"]')

    expect(modelButton.find(
      '[data-testid="model-image-generation-capability"]',
    ).exists()).toBe(true)
    expect(modelButton.find('[data-tip="Reasoning"]').exists()).toBe(false)
    expect(modelButton.find('[data-tip="Web search"]').exists()).toBe(false)
    expect(
      modelButton
        .get('[data-testid="model-price-tier"]')
        .attributes('data-tip'),
    ).toBe('$0.039 / image')
  })

  it('selects a model and closes the picker', async () => {
    const selectionMock = createSelectionMock('other-model')
    const { userModel } = selectionMock

    mocks.useUserModel.mockReturnValue(selectionMock)

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.get('button[aria-label="Choose Image model"]')
      .trigger('click')

    expect(userModel.value).toBe('image-model')
    expect(mocks.requestPersistence).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => {
      const panel = wrapper.find('[data-testid="models-picker-panel"]')

      expect(panel.exists()).toBe(true)
      expect(panel.attributes('style')).toContain('display: none')
    })
  })

  it('filters the list by search query and hides the provider rail', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
      .toBe(true)

    await wrapper.get('[data-testid="models-picker-search"]')
      .setValue('nothing here')

    expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="models-picker-empty"]').text())
      .toContain('No models match')
    expect(wrapper.find('[data-testid="models-picker-clear-filters"]').exists())
      .toBe(false)
  })

  it('keeps deprecated models out of the selectable list', async () => {
    useLegacyCatalog()

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('button[aria-label="Choose Legacy model"]').exists())
      .toBe(false)
    expect(wrapper.find('button[aria-label="Choose Image model"]').exists())
      .toBe(true)
  })

  it('collapses the legacy section by default and counts its models', async () => {
    useLegacyCatalog()

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    const toggle = wrapper.get('[data-testid="models-picker-legacy-toggle"]')

    expect(toggle.text()).toContain('1 legacy model')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="models-picker-legacy-list"]').exists())
      .toBe(false)
  })

  it('reveals the non-selectable legacy rows once expanded', async () => {
    useLegacyCatalog()

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="models-picker-legacy-toggle"]')
      .trigger('click')

    const toggle = wrapper.get('[data-testid="models-picker-legacy-toggle"]')
    const row = wrapper.get('#model-option-legacy-model')

    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.find('[data-testid="models-picker-legacy-list"]').exists())
      .toBe(true)
    expect(row.attributes('aria-disabled')).toBe('true')
    expect(row.find('button[aria-label="Choose Legacy model"]').exists())
      .toBe(false)
    expect(row.find('[data-testid="model-favorite-toggle"]').exists())
      .toBe(false)

    await toggle.trigger('click')

    expect(wrapper.get('[data-testid="models-picker-legacy-toggle"]')
      .attributes('aria-expanded')).toBe('false')
  })

  it('opens the detail panel from a legacy row info button', async () => {
    useLegacyCatalog()

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="models-picker-legacy-toggle"]')
      .trigger('click')
    await wrapper.get('#model-option-legacy-model')
      .get('[data-testid="model-info-trigger"]')
      .trigger('click')

    const panel = wrapper.get('[data-testid="model-detail-panel"]')

    expect(panel.attributes('id')).toBe('model-detail-legacy-model')
    expect(wrapper.get('[data-testid="model-detail-deprecated-notice"]').text())
      .toContain('no longer be selected')
  })

  it('never aims the keyboard highlight at a deprecated selection', async () => {
    useLegacyCatalog()
    mocks.useUserModel.mockReturnValue(createSelectionMock('legacy-model'))

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    const search = wrapper.get('[data-testid="models-picker-search"]')
    const listbox = wrapper.get('[role="listbox"][aria-label="Models"]')

    expect(search.attributes('aria-activedescendant'))
      .toBe('model-option-image-model')
    expect(listbox.find('#model-option-image-model').exists()).toBe(true)
    expect(listbox.find('#model-option-legacy-model').exists()).toBe(false)

    await search.trigger('keydown', { key: 'ArrowDown' })

    expect(search.attributes('aria-activedescendant'))
      .toBe('model-option-second-model')

    await search.trigger('keydown', { key: 'ArrowDown' })

    expect(search.attributes('aria-activedescendant'))
      .toBe('model-option-image-model')

    await search.trigger('keydown', { key: 'Enter' })

    expect(wrapper.emitted()).toBeTruthy()
  })

  it('hides the legacy section when no model is deprecated', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="models-picker-legacy"]').exists())
      .toBe(false)
  })

  it('keeps the listbox free of the legacy section', async () => {
    useLegacyCatalog()

    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()

    const listbox = wrapper.get('[role="listbox"][aria-label="Models"]')

    expect(listbox.find('[data-testid="models-picker-legacy"]').exists())
      .toBe(false)
  })

  it('toggles a favorite through the user settings composable', async () => {
    const wrapper = await mountPicker()

    await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="model-favorite-toggle"]').trigger('click')

    expect(mocks.toggleFavoriteModel).toHaveBeenCalledWith('image-model')
  })

  describe('panel stays mounted across close and reopen', () => {
    function mountAttachedPicker() {
      return mountSuspended(ModelsTrigger, {
        attachTo: document.body,
        props: {
          isWebSearchEnabled: false,
          isImageGenerationEnabled: true,
          isReasoningEnabled: false,
        },
        global: {
          stubs: {
            ClientOnly: {
              template: '<slot />',
            },
          },
        },
      })
    }

    it('keeps the same panel element mounted across close and reopen', async () => {
      const wrapper = await mountPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      await trigger.trigger('click')
      await flushPromises()

      const firstOpenPanel = wrapper.get(
        '[data-testid="models-picker-panel"]',
      ).element

      await trigger.trigger('click')
      await flushPromises()
      await vi.waitFor(() => {
        expect(
          wrapper.get('[data-testid="models-picker-panel"]')
            .attributes('style'),
        ).toContain('display: none')
      })

      await trigger.trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="models-picker-panel"]').element)
        .toBe(firstOpenPanel)
    })

    it('resets search, category, vision and capability filters on reopen', async () => {
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef([{
          id: 'openai/gpt-5.4',
          name: 'GPT-5.4',
          pricing: { input: '0.0000025', output: '0.00001' },
          toolCall: true,
        }]),
        pending: shallowRef(false),
        error: shallowRef(null),
        refresh: mocks.refreshGatewayCatalog,
      })

      const wrapper = await mountPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      await trigger.trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="models-picker-search"]')
        .setValue('nothing here')
      await wrapper.get('[data-testid="models-picker-filter-chat"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-filter-vision"]')
        .trigger('click')

      await trigger.trigger('click')
      await flushPromises()
      await trigger.trigger('click')
      await flushPromises()

      expect(
        wrapper.get<HTMLInputElement>(
          '[data-testid="models-picker-search"]',
        ).element.value,
      ).toBe('')
      expect(
        wrapper.get('[data-testid="models-picker-filter-chat"]')
          .get('button')
          .attributes('aria-pressed'),
      ).toBe('false')
      expect(
        wrapper.get('[data-testid="models-picker-filter-vision"]')
          .get('button')
          .attributes('aria-pressed'),
      ).toBe('false')

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-filter-tool-calling"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-gateway-exit"]')
        .trigger('click')

      await trigger.trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(
        wrapper.get('[data-testid="models-picker-filter-tool-calling"]')
          .get('button')
          .attributes('aria-pressed'),
      ).toBe('false')
    })

    it('focuses the search input on every desktop open, not only the first', async () => {
      const wrapper = await mountAttachedPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      await trigger.trigger('click')
      await flushPromises()
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(
          wrapper.get('[data-testid="models-picker-search"]').element,
        )
      })

      await trigger.trigger('click')
      await flushPromises()
      trigger.element.focus()
      await trigger.trigger('click')
      await flushPromises()

      await vi.waitFor(() => {
        expect(document.activeElement).toBe(
          wrapper.get('[data-testid="models-picker-search"]').element,
        )
      })

      wrapper.unmount()
    })

    it('restores the gateway highlight to the selected option on reopen', async () => {
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef([
          {
            id: 'anthropic/claude-opus-5',
            name: 'Claude Opus 5',
            pricing: { input: '0.0000025', output: '0.00001' },
            toolCall: false,
          },
          {
            id: 'openai/gpt-5.4',
            name: 'GPT-5.4',
            pricing: { input: '0.0000025', output: '0.00001' },
            toolCall: false,
          },
        ]),
        pending: shallowRef(false),
        error: shallowRef(null),
        refresh: mocks.refreshGatewayCatalog,
      })
      mocks.useUserModel.mockReturnValue({
        selection: shallowRef({
          source: 'gateway',
          gatewayId: 'vercel',
          modelId: 'anthropic/claude-opus-5',
        }),
        userModel: shallowRef('anthropic/claude-opus-5'),
      })

      const wrapper = await mountPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      await trigger.trigger('click')
      await flushPromises()

      const search = wrapper.get('[data-testid="models-picker-search"]')

      expect(search.attributes('aria-activedescendant'))
        .toBe('gateway-model-option-anthropic/claude-opus-5')

      await search.trigger('keydown', { key: 'ArrowDown' })

      expect(search.attributes('aria-activedescendant'))
        .toBe('gateway-model-option-openai/gpt-5.4')

      await trigger.trigger('click')
      await flushPromises()
      await trigger.trigger('click')
      await flushPromises()

      await vi.waitFor(() => {
        expect(
          wrapper.get('[data-testid="models-picker-search"]')
            .attributes('aria-activedescendant'),
        ).toBe('gateway-model-option-anthropic/claude-opus-5')
      })
    })

    it('gives the search input focus only after the gateway highlight'
      + ' is restored, so aria-activedescendant is already correct', async () => {
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef([
          {
            id: 'anthropic/claude-opus-5',
            name: 'Claude Opus 5',
            pricing: { input: '0.0000025', output: '0.00001' },
            toolCall: false,
          },
          {
            id: 'openai/gpt-5.4',
            name: 'GPT-5.4',
            pricing: { input: '0.0000025', output: '0.00001' },
            toolCall: false,
          },
        ]),
        pending: shallowRef(false),
        error: shallowRef(null),
        refresh: mocks.refreshGatewayCatalog,
      })
      mocks.useUserModel.mockReturnValue({
        selection: shallowRef({
          source: 'gateway',
          gatewayId: 'vercel',
          modelId: 'anthropic/claude-opus-5',
        }),
        userModel: shallowRef('anthropic/claude-opus-5'),
      })

      const wrapper = await mountAttachedPicker()
      const trigger = wrapper.get('[data-testid="current-model-trigger"]')

      await trigger.trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="models-picker-search"]')
        .trigger('keydown', { key: 'ArrowDown' })

      await trigger.trigger('click')
      await flushPromises()

      const input = wrapper.get<HTMLInputElement>(
        '[data-testid="models-picker-search"]',
      ).element
      const originalFocus = input.focus.bind(input)
      const activeDescendantsAtFocus: Array<string | null> = []

      vi.spyOn(input, 'focus').mockImplementation(() => {
        activeDescendantsAtFocus.push(
          input.getAttribute('aria-activedescendant'),
        )
        originalFocus()
      })

      await trigger.trigger('click')
      await flushPromises()

      await vi.waitFor(() => {
        expect(document.activeElement).toBe(input)
      })

      expect(activeDescendantsAtFocus).toEqual([
        'gateway-model-option-anthropic/claude-opus-5',
      ])

      wrapper.unmount()
    })
  })

  describe('gateway mode', () => {
    const gatewayModel = {
      id: 'anthropic/claude-opus-5',
      name: 'Claude Opus 5',
      contextLength: 200_000,
      pricing: { input: '0.0000025', output: '0.00001' },
      supportsTools: true,
    }

    function useGatewayModels() {
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef([gatewayModel]),
        pending: shallowRef(false),
        error: shallowRef(null),
        refresh: mocks.refreshGatewayCatalog,
      })
    }

    async function openGateway() {
      useGatewayModels()

      const wrapper = await mountPicker()

      await wrapper.get('[data-testid="current-model-trigger"]')
        .trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      return wrapper
    }

    it('renders a rail button per enabled gateway', async () => {
      const wrapper = await mountPicker()

      await wrapper.get('[data-testid="current-model-trigger"]')
        .trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="models-picker-gateway-vercel"]')
        .exists()).toBe(true)
      expect(wrapper.find('[data-testid="models-picker-gateway-openrouter"]')
        .exists()).toBe(true)
      expect(wrapper.find('[data-testid="models-picker-gateway-cloudflare"]')
        .exists()).toBe(true)
    })

    it('replaces provider browsing with an unmistakable gateway mode', async () => {
      const wrapper = await openGateway()

      expect(wrapper.get('[data-testid="models-picker-gateway-banner"]').text())
        .toContain('Vercel AI Gateway')
      expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-filter-free"]')
        .exists()).toBe(true)
      expect(wrapper.find('[data-testid="models-picker-filter-chat"]')
        .exists()).toBe(false)
      expect(wrapper.find('button[aria-label="Choose Image model"]').exists())
        .toBe(false)
      expect(wrapper.get('button[aria-label="Choose Claude Opus 5"]').exists())
        .toBe(true)
    })

    it('never renders the provider-mode legacy section', async () => {
      useLegacyCatalog()

      const wrapper = await openGateway()

      expect(wrapper.find('[data-testid="models-picker-legacy"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="models-picker-legacy-toggle"]')
        .exists()).toBe(false)
    })

    it('returns to provider mode from the banner exit', async () => {
      const wrapper = await openGateway()

      await wrapper.get('[data-testid="models-picker-gateway-exit"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="models-picker-gateway-banner"]')
        .exists()).toBe(false)
      expect(wrapper.get('button[aria-label="Choose Image model"]').exists())
        .toBe(true)
    })

    it('writes a gateway selection instead of a bare model id', async () => {
      const selectionMock = createSelectionMock('image-model')

      mocks.useUserModel.mockReturnValue(selectionMock)

      const wrapper = await openGateway()

      await wrapper.get('button[aria-label="Choose Claude Opus 5"]')
        .trigger('click')

      expect(selectionMock.selection.value).toEqual({
        source: 'gateway',
        gatewayId: 'vercel',
        modelId: 'anthropic/claude-opus-5',
      })
      expect(mocks.requestPersistence).toHaveBeenCalledTimes(1)
    })

    it('routes favorites to the active gateway, not the curated list', async () => {
      const wrapper = await openGateway()

      await wrapper.get('[data-testid="gateway-model-favorite-toggle"]')
        .trigger('click')

      expect(mocks.toggleFavoriteGatewayModel).toHaveBeenCalledWith(
        'vercel',
        'anthropic/claude-opus-5',
      )
      expect(mocks.toggleFavoriteModel).not.toHaveBeenCalled()
    })

    it('offers a retry when the catalog fetch fails', async () => {
      mocks.useGatewayCatalog.mockReturnValue({
        models: shallowRef([]),
        pending: shallowRef(false),
        error: shallowRef(new Error('upstream down')),
        refresh: mocks.refreshGatewayCatalog,
      })

      const wrapper = await mountPicker()

      await wrapper.get('[data-testid="current-model-trigger"]')
        .trigger('click')
      await flushPromises()
      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')
      await wrapper.get('[data-testid="gateway-models-retry"]').trigger('click')

      expect(mocks.refreshGatewayCatalog).toHaveBeenCalled()
    })

    it('keeps arrow-key navigation working over the gateway catalog', async () => {
      const wrapper = await openGateway()
      const search = wrapper.get('[data-testid="models-picker-search"]')

      await search.trigger('keydown', { key: 'ArrowDown' })

      expect(search.attributes('aria-activedescendant'))
        .toBe('gateway-model-option-anthropic/claude-opus-5')
    })

    it('reopens in the mode matching the current selection', async () => {
      useGatewayModels()
      mocks.useUserModel.mockReturnValue({
        selection: shallowRef<ModelSelection>({
          source: 'gateway',
          gatewayId: 'vercel',
          modelId: 'anthropic/claude-opus-5',
        }),
        userModel: shallowRef('anthropic/claude-opus-5'),
      })

      const wrapper = await mountPicker()

      await wrapper.get('[data-testid="current-model-trigger"]')
        .trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="models-picker-gateway-banner"]').text())
        .toContain('Vercel AI Gateway')
    })

    it('rounds the banner and the gateway rail into the panel corners', async () => {
      const wrapper = await openGateway()

      expect(wrapper.get('[data-testid="models-picker-gateway-banner"]')
        .classes()).toContain('rounded-t-2xl')
      expect(wrapper.get('[data-testid="models-picker-gateway-rail"]')
        .classes()).toContain('rounded-b-2xl')
    })

    describe('provider rail', () => {
      const catalog = [
        {
          id: 'anthropic/claude-opus-5',
          name: 'Claude Opus 5',
          pricing: { input: '0.0000025', output: '0.00001' },
        },
        {
          id: 'openai/gpt-5.4',
          name: 'GPT-5.4',
          pricing: { input: '0.0000012', output: '0.00001' },
        },
        {
          id: 'openai/gpt-5.4-mini',
          name: 'GPT-5.4 mini',
          pricing: { input: '0', output: '0' },
        },
      ]

      async function openMultiProviderGateway(
        models: typeof catalog = catalog,
      ) {
        mocks.useGatewayCatalog.mockReturnValue({
          models: shallowRef(models),
          pending: shallowRef(false),
          error: shallowRef(null),
          refresh: mocks.refreshGatewayCatalog,
        })

        const wrapper = await mountPicker()

        await wrapper.get('[data-testid="current-model-trigger"]')
          .trigger('click')
        await flushPromises()
        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')

        return wrapper
      }

      function getRenderedModelNames(
        wrapper: Awaited<ReturnType<typeof mountPicker>>,
      ) {
        return wrapper
          .findAll('li[id^="gateway-model-option-"]')
          .map((option) => {
            return option.get('.truncate').text()
          })
      }

      it('offers a button per underlying provider, most stocked first', async () => {
        const wrapper = await openMultiProviderGateway()
        const buttons = wrapper
          .findAll('[data-testid="models-picker-gateway-provider-rail"] button')
          .map((button) => {
            return button.attributes('data-testid')
          })

        expect(buttons).toEqual([
          'models-picker-gateway-provider-openai',
          'models-picker-gateway-provider-anthropic',
        ])
      })

      it('separates vendors on the left, never stacking two rails', async () => {
        const wrapper = await openMultiProviderGateway()

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(true)
        expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
          .toBe(false)
      })

      it('badges each provider with how many models it carries', async () => {
        const wrapper = await openMultiProviderGateway()

        expect(wrapper.get(
          '[data-testid="models-picker-gateway-provider-openai-count"]',
        ).text()).toBe('2')
        expect(wrapper.get(
          '[data-testid="models-picker-gateway-provider-anthropic-count"]',
        ).text()).toBe('1')
      })

      it('holds the count still while a search narrows the list', async () => {
        const wrapper = await openMultiProviderGateway()

        await wrapper.get('[data-testid="models-picker-search"]')
          .setValue('opus')
        await wrapper.get('[data-testid="models-picker-search"]').setValue('')

        expect(wrapper.get(
          '[data-testid="models-picker-gateway-provider-openai-count"]',
        ).text()).toBe('2')
      })

      it('hands the favorites filter to the gateway rail', async () => {
        mocks.getFavoriteGatewayModels.mockReturnValue(['openai/gpt-5.4'])

        const wrapper = await openMultiProviderGateway()
        const rail = wrapper.get(
          '[data-testid="models-picker-gateway-provider-rail"]',
        )

        expect(rail.find('[data-testid="models-picker-rail-favorites"]')
          .exists()).toBe(true)
        expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
          .toBe(false)
      })

      it('keeps the rail for a lone vendor once a favorite exists', async () => {
        mocks.getFavoriteGatewayModels.mockReturnValue(['openai/gpt-5.4'])

        const wrapper = await openMultiProviderGateway([catalog[1]!])

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(true)
      })

      it('clusters the list by provider in the same order', async () => {
        const wrapper = await openMultiProviderGateway()

        expect(getRenderedModelNames(wrapper))
          .toEqual(['GPT-5.4', 'GPT-5.4 mini', 'Claude Opus 5'])
      })

      it('narrows the list to the picked provider and back', async () => {
        const wrapper = await openMultiProviderGateway()
        const chip = wrapper
          .get('[data-testid="models-picker-gateway-provider-anthropic"]')

        await chip.trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['Claude Opus 5'])

        await chip.trigger('click')

        expect(getRenderedModelNames(wrapper)).toHaveLength(3)
      })

      it('hides the rail for a single-provider catalog', async () => {
        const wrapper = await openMultiProviderGateway([catalog[0]!])

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(false)
      })

      it('hides the rail while a search is narrowing the list', async () => {
        const wrapper = await openMultiProviderGateway()

        await wrapper.get('[data-testid="models-picker-search"]')
          .setValue('gpt')

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(false)
      })

      it('suspends the provider filter for the duration of a search', async () => {
        const wrapper = await openMultiProviderGateway()
        const search = wrapper.get('[data-testid="models-picker-search"]')

        await wrapper
          .get('[data-testid="models-picker-gateway-provider-anthropic"]')
          .trigger('click')
        await search.setValue('gpt')

        expect(getRenderedModelNames(wrapper))
          .toEqual(['GPT-5.4', 'GPT-5.4 mini'])
      })

      it('restores the provider filter a fruitless search cleared', async () => {
        const wrapper = await openMultiProviderGateway()
        const search = wrapper.get('[data-testid="models-picker-search"]')

        await wrapper
          .get('[data-testid="models-picker-gateway-provider-anthropic"]')
          .trigger('click')
        await search.setValue('gpt')
        await search.setValue('')

        expect(getRenderedModelNames(wrapper)).toEqual(['Claude Opus 5'])
        expect(wrapper
          .get('[data-testid="models-picker-gateway-provider-anthropic"]')
          .attributes('aria-pressed'),
        ).toBe('true')
      })

      it('keeps only free models under the free filter', async () => {
        const wrapper = await openMultiProviderGateway()

        await wrapper.get('[data-testid="models-picker-filter-free"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['GPT-5.4 mini'])
        expect(wrapper.get('[data-testid="gateway-model-free"]').text())
          .toContain('Free')
      })

      it('drops a provider button the free filter emptied out', async () => {
        const wrapper = await openMultiProviderGateway()

        await wrapper.get('[data-testid="models-picker-filter-free"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(false)
      })

      it('releases a provider filter the free filter left unreachable', async () => {
        const wrapper = await openMultiProviderGateway()

        await wrapper
          .get('[data-testid="models-picker-gateway-provider-anthropic"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-free"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['GPT-5.4 mini'])
      })

      it('clears every gateway filter from the empty state', async () => {
        const wrapper = await openMultiProviderGateway([catalog[0]!])

        await wrapper.get('[data-testid="models-picker-filter-free"]')
          .trigger('click')
        await wrapper.get('[data-testid="gateway-models-clear-filters"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['Claude Opus 5'])
      })
    })

    describe('capability filters', () => {
      const reasoningModel = {
        id: 'openai/gpt-5.4-reasoning',
        name: 'GPT-5.4 Reasoning',
        pricing: { input: '0.0000025', output: '0.00001' },
        supportsReasoning: true,
        toolCall: false,
      }
      const webSearchModel = {
        id: 'openai/gpt-5.4-search',
        name: 'GPT-5.4 Search',
        pricing: { input: '0.0000025', output: '0.00001' },
        supportsWebSearch: 'native',
        toolCall: false,
      }
      const toolCallModel = {
        id: 'openai/gpt-5.4-tools',
        name: 'GPT-5.4 Tools',
        pricing: { input: '0.0000025', output: '0.00001' },
        toolCall: true,
      }
      const reasoningVisionModel = {
        id: 'anthropic/claude-reasoning-vision',
        name: 'Claude Reasoning Vision',
        pricing: { input: '0.0000025', output: '0.00001' },
        supportsReasoning: true,
        modalities: { input: ['text', 'image'], output: ['text'] },
        toolCall: false,
      }
      const plainModel = {
        id: 'anthropic/claude-plain',
        name: 'Claude Plain',
        pricing: { input: '0.0000025', output: '0.00001' },
        toolCall: false,
      }
      const imageModel = {
        id: 'openai/gpt-5.4-image',
        name: 'GPT-5.4 Image',
        pricing: { input: '0.0000025', output: '0.00001' },
        supportsImageGeneration: true,
        toolCall: false,
      }
      const imageVisionModel = {
        id: 'openai/gpt-5.4-image-vision',
        name: 'GPT-5.4 Image Vision',
        pricing: { input: '0', output: '0' },
        supportsImageGeneration: true,
        modalities: { input: ['text', 'image'], output: ['image'] },
        toolCall: false,
      }
      const capabilityCatalog = [
        reasoningModel,
        webSearchModel,
        toolCallModel,
        reasoningVisionModel,
        plainModel,
        imageModel,
        imageVisionModel,
      ]

      function getRenderedModelNames(
        wrapper: Awaited<ReturnType<typeof mountPicker>>,
      ) {
        return wrapper
          .findAll('li[id^="gateway-model-option-"]')
          .map((option) => {
            return option.get('.truncate').text()
          })
      }

      async function openCapabilityGateway(
        models: typeof capabilityCatalog = capabilityCatalog,
      ) {
        mocks.useGatewayCatalog.mockReturnValue({
          models: shallowRef(models),
          pending: shallowRef(false),
          error: shallowRef(null),
          refresh: mocks.refreshGatewayCatalog,
        })

        const wrapper = await mountPicker()

        await wrapper.get('[data-testid="current-model-trigger"]')
          .trigger('click')
        await flushPromises()
        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')

        return wrapper
      }

      it('offers no capability filters in provider mode', async () => {
        const wrapper = await mountPicker()

        await wrapper.get('[data-testid="current-model-trigger"]')
          .trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="models-picker-filter-reasoning"]')
          .exists()).toBe(false)
        expect(wrapper.find(
          '[data-testid="models-picker-filter-web-search"]',
        ).exists()).toBe(false)
        expect(wrapper.find(
          '[data-testid="models-picker-filter-tool-calling"]',
        ).exists()).toBe(false)
      })

      it('narrows to models with a positive reasoning signal only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual([
          'Claude Reasoning Vision',
          'GPT-5.4 Reasoning',
        ])
      })

      it('narrows to models with a web search resolution only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-web-search"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['GPT-5.4 Search'])
      })

      it('narrows to models with a strict tool-calling gate only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper
          .get('[data-testid="models-picker-filter-tool-calling"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['GPT-5.4 Tools'])
      })

      it('narrows to models with a confirmed image-generation signal only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper
          .get('[data-testid="models-picker-filter-image-generation"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual([
          'GPT-5.4 Image',
          'GPT-5.4 Image Vision',
        ])
      })

      it('excludes a model reporting none of the capability signals', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')
        await wrapper
          .get('[data-testid="models-picker-filter-tool-calling"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper))
          .not.toContain('Claude Plain')
      })

      it('ANDs a capability filter with vision only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-vision"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper))
          .toEqual(['Claude Reasoning Vision'])
      })

      it('ANDs the image generation filter with the free filter', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper
          .get('[data-testid="models-picker-filter-image-generation"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-free"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper))
          .toEqual(['GPT-5.4 Image Vision'])
      })

      it('ANDs the image generation filter with vision only', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper
          .get('[data-testid="models-picker-filter-image-generation"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-vision"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper))
          .toEqual(['GPT-5.4 Image Vision'])
      })

      it('resets the image generation filter from the filter menu Clear '
        + 'action', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper
          .get('[data-testid="models-picker-filter-image-generation"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-clear"]')
          .get('button')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toHaveLength(
          capabilityCatalog.length,
        )
      })

      it('resets capability filters from the filter menu Clear action', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-filter-clear"]')
          .get('button')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toHaveLength(
          capabilityCatalog.length,
        )
      })

      it('resets capability filters from the empty-state Clear filters button', async () => {
        const wrapper = await openCapabilityGateway([toolCallModel])

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')
        await wrapper.get('[data-testid="gateway-models-clear-filters"]')
          .trigger('click')

        expect(getRenderedModelNames(wrapper)).toEqual(['GPT-5.4 Tools'])
      })

      it('drops a vendor rail button a capability filter emptied out', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-web-search"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-rail"]',
        ).exists()).toBe(false)
      })

      it('resets capability filters when switching to another gateway', async () => {
        const wrapper = await openCapabilityGateway()

        await wrapper.get('[data-testid="models-picker-filter-reasoning"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
          .trigger('click')

        expect(
          wrapper.get('[data-testid="models-picker-filter-reasoning"]')
            .get('button')
            .attributes('aria-pressed'),
        ).toBe('false')
      })

      it('omits web search and image generation for Cloudflare but offers '
        + 'them elsewhere', async () => {
        mocks.useGatewayCatalog.mockReturnValue({
          models: shallowRef(capabilityCatalog),
          pending: shallowRef(false),
          error: shallowRef(null),
          refresh: mocks.refreshGatewayCatalog,
        })

        const wrapper = await mountPicker()

        await wrapper.get('[data-testid="current-model-trigger"]')
          .trigger('click')
        await flushPromises()
        await wrapper.get('[data-testid="models-picker-gateway-cloudflare"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="models-picker-filter-web-search"]',
        ).exists()).toBe(false)
        expect(wrapper.find(
          '[data-testid="models-picker-filter-image-generation"]',
        ).exists()).toBe(false)
        expect(wrapper.find('[data-testid="models-picker-filter-reasoning"]')
          .exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="models-picker-filter-tool-calling"]',
        ).exists()).toBe(true)

        await wrapper.get('[data-testid="models-picker-gateway-cloudflare"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="models-picker-filter-web-search"]',
        ).exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="models-picker-filter-image-generation"]',
        ).exists()).toBe(true)
      })

      it('offers the image generation filter for Vercel', async () => {
        const wrapper = await openCapabilityGateway()

        expect(wrapper.find(
          '[data-testid="models-picker-filter-image-generation"]',
        ).exists()).toBe(true)
      })
    })

    describe('error state', () => {
      it('surfaces the structured why and fix from the server error', async () => {
        const error = Object.assign(new Error('Failed to fetch'), {
          data: {
            message: 'Failed to fetch Cloudflare AI Gateway model catalog',
            data: {
              why: 'Cloudflare returned HTTP 403 (error code 10000)',
              fix: 'API token needs Account > Workers AI > Read. Edit the '
                + 'token in the Cloudflare dashboard, then retry.',
            },
          },
        })

        mocks.useGatewayCatalog.mockReturnValue({
          models: shallowRef([]),
          pending: shallowRef(false),
          error: shallowRef(error),
          refresh: mocks.refreshGatewayCatalog,
        })

        const wrapper = await mountPicker()

        await wrapper.get('[data-testid="current-model-trigger"]')
          .trigger('click')
        await flushPromises()
        await wrapper.get('[data-testid="models-picker-gateway-cloudflare"]')
          .trigger('click')

        expect(
          wrapper.get('[data-testid="gateway-models-error-why"]').text(),
        ).toBe('Cloudflare returned HTTP 403 (error code 10000)')
        expect(
          wrapper.get('[data-testid="gateway-models-error-fix"]').text(),
        ).toContain('Workers AI > Read')
      })
    })
  })
})
