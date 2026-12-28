import type { GatewayId } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import type { VoiceChatSettings } from '#shared/types/voice-chat.d'
import type {
  AllowedModelInput,
  ModelLimits,
} from '#shared/utils/allowed-models'
import { isAllowedModel, readAllowedModelKey } from '#shared/utils/allowed-models'
import { NO_OFF_TOOLS } from '#shared/utils/tool-switches'
import type { ReadAloudSettings } from '#shared/types/read-aloud.d'
import {
  mergeReadAloudSettings,
  READ_ALOUD_FEATURE_KEY,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import {
  isChainedVoiceChatNext,
  mergeVoiceChatSettings,
  resolveVoiceChatModel,
  resolveVoiceChatSettings,
  VOICE_CHAT_FEATURE_KEY,
} from '#shared/utils/voice-chat'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import Panel
  from '../../../../../app/components/ChatInput/ModelsTrigger/Panel.vue'

const mocks = vi.hoisted(() => ({
  getProviders: vi.fn(),
  useDevice: vi.fn(),
  useUserSetting: vi.fn(),
  useUserKeys: vi.fn(),
  useGatewayCatalog: vi.fn(),
  toggleFavoriteModel: vi.fn(),
  toggleFavoriteGatewayModel: vi.fn(),
  toggleFavoriteVoiceModel: vi.fn(),
  getFavoriteGatewayModels: vi.fn(),
  refreshGatewayCatalog: vi.fn(),
  refreshUserKeys: vi.fn(),
  googleDataReasonFor: vi.fn(),
  setVoiceChat: vi.fn(),
  setReadAloud: vi.fn(),
}))

mockNuxtImport('useGoogleDataRecipientReason', () => {
  return () => ({ googleDataReasonFor: mocks.googleDataReasonFor })
})

mockNuxtImport('getProviders', () => mocks.getProviders)
mockNuxtImport('useDevice', () => mocks.useDevice)
mockNuxtImport('useUserSetting', () => mocks.useUserSetting)
mockNuxtImport('useUserKeys', () => mocks.useUserKeys)
mockNuxtImport('useGatewayCatalog', () => mocks.useGatewayCatalog)

const keyedProviderIds = shallowRef<string[]>([])
const modelLimits = shallowRef<ModelLimits | null>(null)
const isResearchOff = shallowRef<boolean>(false)

mockNuxtImport('useSpacePolicy', () => () => ({
  space: computed(() => modelLimits.value && { name: 'Acme' }),
  modelLimits,
  offTools: computed(() => modelLimits.value?.offTools ?? NO_OFF_TOOLS),
  isProviderHidden: (id: string) => {
    return modelLimits.value?.hiddenProviders.has(id) ?? false
  },
  isGatewayAllowed: (gatewayId: string) => {
    const { allowedModels, hiddenProviders } = modelLimits.value ?? {}

    return !hiddenProviders?.has(gatewayId)
      && (!allowedModels || [...allowedModels].some((key) => {
        return readAllowedModelKey(key).gatewayId === gatewayId
      }))
  },
  isFeatureGroupOff: (groupKey: string) => {
    return groupKey === 'research' && isResearchOff.value
  },
  isModelAllowed: (model: AllowedModelInput) => {
    return isAllowedModel(modelLimits.value, model)
  },
}))

const isVoiceChatOn = shallowRef<boolean>(false)
const isChainedOffered = shallowRef<boolean>(false)
const isReadAloudOn = shallowRef<boolean>(false)
const readAloud = shallowRef<ReadAloudSettings>(resolveReadAloudSettings(null))
const voiceChat = shallowRef<VoiceChatSettings>(resolveVoiceChatSettings(null))

mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => ({
    enabled: true,
    active: key === READ_ALOUD_FEATURE_KEY
      ? isReadAloudOn.value
      : key !== VOICE_CHAT_FEATURE_KEY || isVoiceChatOn.value,
    variant: null,
  }))
})
mockNuxtImport('useVoiceCall', () => {
  return () => ({
    model: computed(() => {
      return resolveVoiceChatModel(voiceChat.value.model, (keyProviderId) => {
        return keyedProviderIds.value.includes(keyProviderId)
      })
    }),
    isChained: computed(() => {
      return isChainedOffered.value
        && isChainedVoiceChatNext(voiceChat.value.model, (keyProviderId) => {
          return keyedProviderIds.value.includes(keyProviderId)
        })
    }),
    hasVoiceChatKey: computed(() => {
      return ['openai', 'google', 'xai', 'vercel-gateway'].some((id) => {
        return keyedProviderIds.value.includes(id)
      }) || isChainedOffered.value
    }),
    chained: {
      isOffered: isChainedOffered,
      hasVoiceKey: ref<boolean>(true),
      isDeviceVoice: ref<boolean>(true),
      modelsText: ref<string>('Dictation: A. Read aloud: B.'),
    },
  })
})

const baseModel = {
  description: 'A model',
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
} as unknown as Omit<Model, 'id' | 'name'>

const googleModel = {
  ...baseModel,
  id: 'google-model',
  name: 'Google model',
} as Model

const imageModel = {
  ...baseModel,
  id: 'image-model',
  name: 'Image model',
  modalities: {
    input: ['text'],
    output: ['image'],
  },
} as Model

const openAiModel = {
  ...baseModel,
  id: 'openai-model',
  name: 'OpenAI model',
} as Model

function transcriptionModel(id: string, name: string) {
  return {
    id,
    name,
    description: 'Speech to text',
    priceTier: '$',
    price: { unit: 'minute', perMinute: 0.004, display: '$0.004 / minute' },
    languages: {
      coverage: 'broad',
      count: 50,
      autoDetect: true,
      hint: 'single',
    },
    returnsLanguage: false,
    priceSource: 'https://example.com',
    priceCheckedAt: '2026-12-14',
  }
}

const gatewayModel = {
  id: 'anthropic/claude-opus-5',
  name: 'Claude Opus 5',
  pricing: { input: '0.0000025', output: '0.00001' },
  toolCall: false,
}

function mountPanel(props: Partial<{
  isOpen: boolean
  selectedModelId: string | null
  selectedGatewayId: GatewayId | null
  filterModel: (model: Model) => boolean
  recommendedModelIds: string[]
  recommendedFilter: boolean
  layout: 'popover' | 'sheet'
  voiceInput: boolean
  openInVoice: boolean
}> = {}) {
  return mountSuspended(Panel, {
    attachTo: document.body,
    props: {
      isOpen: true,
      selectedModelId: 'google-model',
      selectedGatewayId: null,
      ...props,
    },
    global: {
      stubs: {
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  })
}

describe('ChatInput/ModelsTrigger/Panel', () => {
  beforeEach(() => {
    mocks.googleDataReasonFor.mockReset()
    mocks.googleDataReasonFor.mockReturnValue('')
    keyedProviderIds.value = ['google', 'vercel']
    modelLimits.value = null
    isResearchOff.value = false
    isVoiceChatOn.value = false
    voiceChat.value = resolveVoiceChatSettings(null)
    isReadAloudOn.value = false
    readAloud.value = resolveReadAloudSettings(null)
    mocks.setReadAloud.mockReset()
    mocks.setReadAloud.mockImplementation(async (patch) => {
      readAloud.value = mergeReadAloudSettings(readAloud.value, patch)

      return true
    })
    mocks.setVoiceChat.mockReset()
    mocks.setVoiceChat.mockImplementation(async (patch) => {
      voiceChat.value = mergeVoiceChatSettings(voiceChat.value, patch)

      return true
    })

    mocks.getProviders.mockReturnValue({
      providers: [
        {
          id: 'google',
          name: 'Google AI Studio',
          models: [googleModel, imageModel],
        },
        { id: 'openai', name: 'OpenAI', models: [openAiModel] },
      ],
    })
    mocks.useDevice.mockReturnValue({
      isIos: false,
      isAndroid: false,
      isDesktop: true,
    })
    mocks.getFavoriteGatewayModels.mockReturnValue([])
    mocks.useUserSetting.mockReturnValue({
      favoriteModels: shallowRef<string[]>([]),
      favoriteGatewayModels: shallowRef({}),
      getFavoriteGatewayModels: mocks.getFavoriteGatewayModels,
      toggleFavoriteModel: mocks.toggleFavoriteModel,
      toggleFavoriteGatewayModel: mocks.toggleFavoriteGatewayModel,
      favoriteVoiceModels: shallowRef<string[]>([]),
      toggleFavoriteVoiceModel: mocks.toggleFavoriteVoiceModel,
      voiceInput: shallowRef({
        model: null,
        language: null,
        holdSpace: null,
        noticeAckProviders: [],
        silenceNoticeSeen: false,
      }),
      setVoiceInput: vi.fn(async () => true),
      voiceChat: computed(() => voiceChat.value),
      setVoiceChat: mocks.setVoiceChat,
      readAloud: computed(() => readAloud.value),
      setReadAloud: mocks.setReadAloud,
    })
    mocks.useUserKeys.mockReturnValue({
      pending: shallowRef(false),
      error: shallowRef(null),
      hasKey: vi.fn(),
      hasKeyForProvider: (providerOrGatewayId: string) => {
        return keyedProviderIds.value.includes(providerOrGatewayId)
      },
      hasAnyKey: computed(() => keyedProviderIds.value.length > 0),
      areModelKeysOff: shallowRef(false),
      savedKeyProviderIds: computed(() => keyedProviderIds.value),
      refresh: mocks.refreshUserKeys,
    })
    mocks.useGatewayCatalog.mockReturnValue({
      models: shallowRef([gatewayModel]),
      pending: shallowRef(false),
      error: shallowRef(null),
      refresh: mocks.refreshGatewayCatalog,
    })
  })

  describe('in a chat that holds Google data', () => {
    const reason = 'Confirm that your Gemini key is on a paid Google Cloud '
      + 'project to use it with Google data.'

    beforeEach(() => {
      mocks.googleDataReasonFor.mockImplementation((recipient: {
        providerId?: string
        gatewayId?: string
      }) => {
        return recipient.providerId === 'google' || recipient.gatewayId
          ? reason
          : ''
      })
    })

    it('marks a refused provider model and never selects it', async () => {
      keyedProviderIds.value = ['google', 'openai', 'vercel']

      const wrapper = await mountPanel({ selectedModelId: 'openai-model' })
      const blocked = wrapper.get('#model-option-image-model')

      expect(blocked.attributes('aria-disabled')).toBe('true')
      expect(blocked.text()).toContain(reason)
      expect(mocks.googleDataReasonFor).toHaveBeenCalledWith({
        providerId: 'google',
        modelId: 'image-model',
      })

      await wrapper.get('button[aria-label="Choose OpenAI model"]')
        .trigger('click')

      expect(wrapper.emitted('select')).toEqual([[{
        modelId: 'openai-model',
        gatewayId: null,
      }]])
      wrapper.unmount()
    })

    it('marks a refused gateway model and never selects it', async () => {
      const wrapper = await mountPanel({
        selectedModelId: 'anthropic/claude-opus-5',
        selectedGatewayId: 'vercel',
      })

      expect(wrapper.find('button[aria-label="Choose Claude Opus 5"]')
        .exists()).toBe(false)
      expect(wrapper.get('[data-testid="gateway-model-google-data-blocked"]')
        .attributes('data-tip')).toBe(reason)
      expect(wrapper.emitted('select')).toBeUndefined()
      wrapper.unmount()
    })
  })

  it('shows only the models that the organization allows', async () => {
    modelLimits.value = {
      allowedModels: new Set(['google-model']),
      hiddenProviders: new Set(),
      highestPrice: null,
      offTools: new Set(),
    }

    const wrapper = await mountPanel()

    expect(wrapper.find('button[aria-label="Choose Google model"]').exists())
      .toBe(true)
    expect(wrapper.find('button[aria-label="Choose Image model"]').exists())
      .toBe(false)
    expect(wrapper.text()).not.toContain('OpenAI model')
    expect(wrapper.text()).not.toContain('Acme')

    wrapper.unmount()
  })

  it('shows nothing of the tools that the organization turned off', async () => {
    mocks.getProviders.mockReturnValue({
      providers: [{
        id: 'google',
        name: 'Google AI Studio',
        models: [{
          ...googleModel, tools: ['web_search', 'image_generation'],
        }],
      }],
    })
    mocks.useGatewayCatalog.mockReturnValue({
      models: shallowRef([
        { ...gatewayModel, supportsWebSearch: 'native' },
        {
          id: 'vendor/painter',
          name: 'Painter',
          supportsImageGeneration: true,
        },
      ]),
      pending: shallowRef(false),
      error: shallowRef(null),
      refresh: mocks.refreshGatewayCatalog,
    })

    async function read(selected: Parameters<typeof mountPanel>[0]) {
      const wrapper = await mountPanel(selected)
      const html = wrapper.html()

      wrapper.unmount()

      return {
        search: /web search/i.test(html),
        images: /image generation/i.test(html),
        painter: html.includes('Painter'),
      }
    }

    const gateway = {
      selectedModelId: gatewayModel.id, selectedGatewayId: 'vercel',
    } as const

    expect(await read({}))
      .toEqual({ search: true, images: true, painter: false })
    expect(await read(gateway))
      .toEqual({ search: true, images: true, painter: true })

    modelLimits.value = {
      allowedModels: null,
      hiddenProviders: new Set(),
      highestPrice: null,
      offTools: new Set(['web-search', 'image-generation']),
    }

    expect(await read({}))
      .toEqual({ search: false, images: false, painter: false })
    expect(await read(gateway))
      .toEqual({ search: false, images: false, painter: false })
  })

  it('hides the research models while deep research is off', async () => {
    const providers = mocks.getProviders()

    mocks.getProviders.mockReturnValue({
      ...providers,
      providers: [{
        ...providers.providers[0],
        models: [googleModel, {
          ...googleModel,
          id: 'research-model',
          name: 'Research model',
          research: { levels: ['standard'] },
        }],
      }],
    })

    const wrapper = await mountPanel()
    const isListed = (name: string) => {
      return wrapper.find(`button[aria-label="Choose ${name}"]`).exists()
    }

    expect(isListed('Research model')).toBe(true)

    isResearchOff.value = true
    await nextTick()

    expect(isListed('Research model')).toBe(false)
    expect(isListed('Google model')).toBe(true)

    wrapper.unmount()
  })

  it('emits a provider selection when a keyed row is clicked', async () => {
    const wrapper = await mountPanel()

    await wrapper.get('button[aria-label="Choose Image model"]')
      .trigger('click')

    expect(wrapper.emitted('select')).toEqual([[{
      modelId: 'image-model',
      gatewayId: null,
    }]])

    wrapper.unmount()
  })

  it('emits a gateway selection when a gateway model is clicked', async () => {
    const wrapper = await mountPanel({
      selectedModelId: 'anthropic/claude-opus-5',
      selectedGatewayId: 'vercel',
    })

    expect(wrapper.get('[data-testid="models-picker-gateway-banner"]').text())
      .toContain('Vercel AI Gateway')

    await wrapper.get('button[aria-label="Choose Claude Opus 5"]')
      .trigger('click')

    expect(wrapper.emitted('select')).toEqual([[{
      modelId: 'anthropic/claude-opus-5',
      gatewayId: 'vercel',
    }]])

    wrapper.unmount()
  })

  it('scrolls to the top while a gateway catalog loads', async () => {
    mocks.useGatewayCatalog.mockReturnValue({
      models: shallowRef([]),
      pending: shallowRef(true),
      error: shallowRef(null),
      refresh: mocks.refreshGatewayCatalog,
    })

    const wrapper = await mountPanel()
    const results = wrapper.get('[data-testid="models-picker-results"]')
      .element as HTMLElement
    let scrollTop = 240

    Object.defineProperty(results, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value
      },
    })

    const gatewayButton = wrapper
      .findAll('[data-testid="models-picker-gateway-rail"] button')
      .find((button) => {
        return button.text().includes('Vercel')
      })

    await gatewayButton?.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="gateway-models-loading"]').exists())
      .toBe(true)
    expect(scrollTop).toBe(0)

    wrapper.unmount()
  })

  it('never emits a selection for a keyless provider row', async () => {
    const wrapper = await mountPanel()

    await wrapper.get('#model-option-openai-model div').trigger('click')

    expect(wrapper.emitted('select')).toBeUndefined()

    wrapper.unmount()
  })

  it('hides the curated models the caller filter rejects', async () => {
    const wrapper = await mountPanel({
      filterModel: (model) => {
        return !model.modalities.output.includes('image')
      },
    })

    expect(wrapper.find('#model-option-image-model').exists()).toBe(false)
    expect(wrapper.find('#model-option-google-model').exists()).toBe(true)

    wrapper.unmount()
  })

  it('badges only the recommended rows', async () => {
    const wrapper = await mountPanel({
      recommendedModelIds: ['image-model'],
    })
    const badges = wrapper.findAll('[data-testid="model-recommended"]')

    expect(badges).toHaveLength(1)
    expect(
      wrapper.get('#model-option-image-model')
        .find('[data-testid="model-recommended"]')
        .exists(),
    ).toBe(true)

    wrapper.unmount()
  })

  describe('recommendedFilter', () => {
    const recommendedProps = {
      recommendedFilter: true,
      recommendedModelIds: ['google-model'],
    }

    it('keeps the filter dropdown and no toggle by default', async () => {
      const wrapper = await mountPanel()

      expect(wrapper.find('[data-testid="models-picker-filter-trigger"]').exists())
        .toBe(true)
      expect(wrapper.find('[data-testid="memory-picker-filter-all"]').exists())
        .toBe(false)

      wrapper.unmount()
    })

    it('swaps the dropdown for an All and Recommended toggle', async () => {
      const wrapper = await mountPanel(recommendedProps)

      expect(wrapper.find('[data-testid="models-picker-filter-trigger"]').exists())
        .toBe(false)
      expect(wrapper.get('[data-testid="memory-picker-filter-all"]')
        .attributes('aria-pressed')).toBe('true')
      expect(wrapper.get('[data-testid="memory-picker-filter-recommended"]')
        .attributes('aria-pressed')).toBe('false')

      wrapper.unmount()
    })

    it('narrows to the recommended ids and All restores', async () => {
      const wrapper = await mountPanel(recommendedProps)

      await wrapper.get('[data-testid="memory-picker-filter-recommended"]')
        .trigger('click')

      expect(wrapper.find('#model-option-google-model').exists()).toBe(true)
      expect(wrapper.find('#model-option-image-model').exists()).toBe(false)
      expect(wrapper.find('#model-option-openai-model').exists()).toBe(false)
      expect(wrapper.get('[data-testid="memory-picker-filter-recommended"]')
        .attributes('aria-pressed')).toBe('true')

      await wrapper.get('[data-testid="memory-picker-filter-all"]')
        .trigger('click')

      expect(wrapper.find('#model-option-image-model').exists()).toBe(true)
      expect(wrapper.find('#model-option-openai-model').exists()).toBe(true)

      wrapper.unmount()
    })

    it('resets to All when the panel is prepared to open again', async () => {
      const wrapper = await mountPanel(recommendedProps)

      await wrapper.get('[data-testid="memory-picker-filter-recommended"]')
        .trigger('click')
      await (wrapper.vm as unknown as {
        prepareOpen: () => Promise<void>
      }).prepareOpen()

      expect(wrapper.get('[data-testid="memory-picker-filter-all"]')
        .attributes('aria-pressed')).toBe('true')
      expect(wrapper.find('#model-option-image-model').exists()).toBe(true)

      wrapper.unmount()
    })

    describe('in a gateway view', () => {
      const gatewayProps = {
        ...recommendedProps,
        selectedModelId: 'anthropic/claude-haiku-5.5',
        selectedGatewayId: 'openrouter' as GatewayId,
      }
      const gatewayCatalog = [
        { id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5' },
        { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
        { id: 'google/gemini-3.1-flash-lite', name: 'Gemini Flash Lite' },
        { id: 'openai/gpt-6-luna-mini', name: 'GPT-6 Luna Mini' },
      ]

      beforeEach(() => {
        keyedProviderIds.value = ['google', 'openrouter']
        mocks.getProviders.mockReturnValue({
          providers: [
            {
              id: 'anthropic',
              name: 'Anthropic',
              models: [{
                ...baseModel,
                id: 'claude-haiku-5-5',
                name: 'Claude Haiku 5.5',
              }],
            },
            {
              id: 'google',
              name: 'Google AI Studio',
              models: [{
                ...baseModel,
                id: 'gemini-3.1-flash-lite',
                name: 'Gemini Flash Lite',
              }],
            },
            {
              id: 'openai',
              name: 'OpenAI',
              models: [{
                ...baseModel,
                id: 'gpt-6-luna',
                name: 'GPT-6 Luna',
              }],
            },
          ],
        })
        mocks.useGatewayCatalog.mockReturnValue({
          models: shallowRef(gatewayCatalog),
          pending: shallowRef(false),
          error: shallowRef(null),
          refresh: mocks.refreshGatewayCatalog,
        })
      })

      function mountGatewayPanel(
        props: Parameters<typeof mountPanel>[0] = {},
      ) {
        return mountPanel({
          ...gatewayProps,
          recommendedModelIds: ['claude-haiku-5-5', 'gemini-3.1-flash-lite'],
          ...props,
        })
      }

      it('shows the toggle in place of the dropdown', async () => {
        const wrapper = await mountGatewayPanel()

        expect(wrapper.find('[data-testid="models-picker-gateway-banner"]')
          .exists()).toBe(true)
        expect(wrapper.get('[data-testid="memory-picker-filter-all"]')
          .attributes('aria-pressed')).toBe('true')
        expect(wrapper.get('[data-testid="memory-picker-filter-recommended"]')
          .attributes('aria-pressed')).toBe('false')
        expect(wrapper.find('[data-testid="models-picker-filter-trigger"]')
          .exists()).toBe(false)
        expect(wrapper.findAll('button[aria-label^="Choose "]'))
          .toHaveLength(4)

        wrapper.unmount()
      })

      it('badges only the gateway models mapped to a recommended model', async () => {
        const wrapper = await mountGatewayPanel()
        const badged = wrapper
          .findAll('[data-testid="gateway-model-recommended"]')

        expect(badged).toHaveLength(2)
        expect(
          wrapper.get('#gateway-model-option-anthropic\\/claude-haiku-5\\.5')
            .find('[data-testid="gateway-model-recommended"]')
            .exists(),
        ).toBe(true)
        expect(
          wrapper.get('#gateway-model-option-openai\\/gpt-6-luna-mini')
            .find('[data-testid="gateway-model-recommended"]')
            .exists(),
        ).toBe(false)

        wrapper.unmount()
      })

      it('narrows the gateway list to recommended models and All restores', async () => {
        const wrapper = await mountGatewayPanel()

        await wrapper.get('[data-testid="memory-picker-filter-recommended"]')
          .trigger('click')

        expect(wrapper.get('[data-testid="memory-picker-filter-recommended"]')
          .attributes('aria-pressed')).toBe('true')
        expect(wrapper.findAll('button[aria-label^="Choose "]')
          .map((button) => {
            return button.attributes('aria-label')
          }).sort()).toEqual([
          'Choose Claude Haiku 5.5',
          'Choose Gemini Flash Lite',
        ])

        await wrapper.get('[data-testid="memory-picker-filter-all"]')
          .trigger('click')

        expect(wrapper.findAll('button[aria-label^="Choose "]'))
          .toHaveLength(4)

        wrapper.unmount()
      })

      it('shrinks the provider groups with the Recommended filter', async () => {
        const wrapper = await mountGatewayPanel()

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-openai"]',
        ).exists()).toBe(true)

        await wrapper.get('[data-testid="memory-picker-filter-recommended"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-anthropic"]',
        ).exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-google"]',
        ).exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="models-picker-gateway-provider-openai"]',
        ).exists()).toBe(false)

        wrapper.unmount()
      })

      it('badges nothing and keeps the dropdown without the memory props', async () => {
        const wrapper = await mountPanel({
          selectedModelId: 'anthropic/claude-haiku-5.5',
          selectedGatewayId: 'openrouter',
        })

        expect(wrapper.find('[data-testid="gateway-model-recommended"]')
          .exists()).toBe(false)
        expect(wrapper.find('[data-testid="memory-picker-filter-all"]')
          .exists()).toBe(false)
        expect(wrapper.find('[data-testid="models-picker-filter-trigger"]')
          .exists()).toBe(true)

        wrapper.unmount()
      })

      it('resets the Recommended filter when switching away and back', async () => {
        const wrapper = await mountGatewayPanel()

        await wrapper.get('[data-testid="memory-picker-filter-recommended"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-gateway-exit"]')
          .trigger('click')

        expect(wrapper.get('[data-testid="memory-picker-filter-all"]')
          .attributes('aria-pressed')).toBe('true')

        wrapper.unmount()
      })
    })
  })

  it('shows the Voice chip only with an OpenAI or Google key', async () => {
    keyedProviderIds.value = ['anthropic']

    const keyless = await mountPanel({ voiceInput: true })

    expect(keyless.find('[data-testid="models-picker-voice-chip"]').exists())
      .toBe(false)

    keyless.unmount()
    keyedProviderIds.value = ['google']

    const keyed = await mountPanel({ voiceInput: true })

    expect(keyed.find('[data-testid="models-picker-voice-chip"]').exists())
      .toBe(true)
  })

  describe('voice filter', () => {
    beforeEach(() => {
      keyedProviderIds.value = ['google', 'openai', 'vercel']
      mocks.getProviders.mockReturnValue({
        providers: [
          {
            id: 'google',
            name: 'Google AI Studio',
            models: [googleModel, imageModel],
            transcriptionModels: [
              transcriptionModel('gemini-transcribe-1', 'Gemini Transcribe 1'),
            ],
          },
          {
            id: 'openai',
            name: 'OpenAI',
            models: [openAiModel],
            transcriptionModels: [
              transcriptionModel('gpt-transcribe', 'GPT Transcribe'),
            ],
          },
          { id: 'anthropic', name: 'Anthropic', models: [baseModel] },
        ],
      })
    })

    async function mountVoice() {
      const wrapper = await mountPanel({ voiceInput: true })

      await wrapper.get('[data-testid="models-picker-voice-chip"]')
        .trigger('click')

      return wrapper
    }

    it('shows voice models in the provider view and keeps the rail',
      async () => {
        const wrapper = await mountVoice()

        expect(wrapper.find('[data-testid="models-picker-voice-list"]')
          .exists()).toBe(true)
        expect(wrapper.find('#model-option-google-model').exists())
          .toBe(false)
        expect(wrapper.find('[data-testid="models-picker-rail"]').exists())
          .toBe(true)
        expect(wrapper.find('[data-testid="models-picker-rail-anthropic"]')
          .exists()).toBe(false)
        expect(wrapper.get('[data-testid="models-picker-rail-openai-count"]')
          .text()).toBe('1')
        expect(wrapper.find('[data-testid="models-picker-search-row"]')
          .exists()).toBe(true)
        expect(wrapper.find('[data-testid="models-picker-filter-trigger"]')
          .exists()).toBe(false)

        wrapper.unmount()
      })

    it('opens on the voice list and asks for a model when asked to',
      async () => {
        const wrapper = await mountPanel({
          voiceInput: true,
          openInVoice: true,
        })

        expect(wrapper.find('[data-testid="models-picker-voice-list"]')
          .exists()).toBe(true)
        const banner = wrapper.get('[data-testid="models-picker-voice-banner"]')

        expect(banner.text()).toContain('Voice input · choose a model')
        expect(banner.text()).not.toContain('dictation')

        wrapper.unmount()
      })

    describe('read aloud models', () => {
      async function mountReadAloud() {
        const wrapper = await mountVoice()

        await wrapper.get('[data-testid="models-picker-voice-kind-read-aloud"]')
          .setValue(true)

        return wrapper
      }

      beforeEach(() => {
        isReadAloudOn.value = true
      })

      it('lists only the direct models and no language', async () => {
        const wrapper = await mountReadAloud()

        expect(wrapper.find(
          '[data-testid="read-aloud-model-gpt-realtime-2.1-mini"]',
        ).exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="read-aloud-model-vercel:spacexai/grok-tts"]',
        ).exists()).toBe(false)
        expect(wrapper.get('[data-testid="models-picker-voice-banner"]').text())
          .toContain('Read aloud · used only for reading replies')
        expect(wrapper.find('[data-testid="models-picker-voice-language"]')
          .exists()).toBe(false)
        wrapper.unmount()
      })

      it('saves a picked model and voice', async () => {
        const wrapper = await mountReadAloud()

        await wrapper.get(
          '[data-testid="read-aloud-model-gpt-realtime-2.1-mini"]',
        ).trigger('click')

        expect(mocks.setReadAloud)
          .toHaveBeenCalledWith({ model: 'gpt-realtime-2.1-mini' })

        await wrapper.get('[data-testid="read-aloud-settings-voice"]')
          .setValue('cedar')

        expect(mocks.setReadAloud)
          .toHaveBeenCalledWith({ voices: { openai: { any: 'cedar' } } })
        wrapper.unmount()
      })

      it('shows the models of a gateway by their maker', async () => {
        const wrapper = await mountReadAloud()

        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')
        await wrapper.get('[data-testid="models-picker-gateway-provider-xai"]')
          .trigger('click')

        expect(wrapper.find(
          '[data-testid="read-aloud-model-vercel:spacexai/grok-tts"]',
        ).exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="read-aloud-model-vercel:elevenlabs/eleven-flash-v2.5"]',
        ).exists()).toBe(false)
        wrapper.unmount()
      })
    })

    describe('voice chat models', () => {
      async function mountVoiceChat() {
        const wrapper = await mountVoice()

        await wrapper.get('[data-testid="models-picker-voice-kind-chat"]')
          .setValue(true)

        return wrapper
      }

      beforeEach(() => {
        isVoiceChatOn.value = true
        isChainedOffered.value = false
      })

      it('has no switch while voice chats are off', async () => {
        isVoiceChatOn.value = false

        const wrapper = await mountVoice()

        expect(wrapper.find('[data-testid="models-picker-voice-kind"]')
          .exists()).toBe(false)
        wrapper.unmount()
      })

      it('lists the live models apart from the dictation models', async () => {
        const wrapper = await mountVoiceChat()

        expect(wrapper.find('[data-testid="models-picker-voice-list"]')
          .exists()).toBe(false)
        expect(wrapper.find('[data-testid="voice-chat-model-gpt-live-1.2"]')
          .exists()).toBe(true)
        expect(wrapper.find(
          '[data-testid="voice-chat-model-vercel:openai/gpt-live-1.2"]',
        ).exists()).toBe(false)
        expect(wrapper.get('[data-testid="models-picker-voice-banner"]').text())
          .toContain('Voice chat · used only for voice chats')
        expect(wrapper.find('[data-testid="models-picker-rail-anthropic"]')
          .exists()).toBe(false)
        wrapper.unmount()
      })

      it('chooses a model and then its voice', async () => {
        const wrapper = await mountVoiceChat()

        await wrapper.get('[data-testid="voice-chat-model-gemini-live-1"]')
          .trigger('click')
        await flushPromises()

        expect(mocks.setVoiceChat)
          .toHaveBeenCalledWith({ model: 'gemini-live-1' })
        expect(wrapper.emitted('close')).toBeUndefined()

        await wrapper.get('[data-testid="voice-chat-model-masculine"]')
          .setValue(true)

        expect(mocks.setVoiceChat)
          .toHaveBeenLastCalledWith({ presentation: 'masculine' })
        expect(wrapper.get('[data-testid="voice-chat-settings-voice"]').text())
          .toContain('Puck')
        wrapper.unmount()
      })

      it('offers dictation and read aloud below the live models', async () => {
        isChainedOffered.value = true

        const wrapper = await mountVoiceChat()
        const row = wrapper.get(
          '[data-testid="voice-chat-model-dictation-read-aloud"]',
        )

        expect(row.text()).toContain('By use')
        await row.trigger('click')
        await flushPromises()

        expect(mocks.setVoiceChat)
          .toHaveBeenCalledWith({ model: 'dictation-read-aloud' })
        expect(wrapper.get('[data-testid="voice-chat-chained-models"]').text())
          .toContain('Dictation: A. Read aloud: B.')

        await wrapper.get('[data-testid="models-picker-rail-openai"]')
          .trigger('click')
        await flushPromises()

        expect(wrapper.find(
          '[data-testid="voice-chat-model-dictation-read-aloud"]',
        ).exists()).toBe(false)
        wrapper.unmount()
      })

      it('moves the highlight to the model that was clicked', async () => {
        const wrapper = await mountVoiceChat()
        const search = wrapper.get('[data-testid="models-picker-search"]')

        await wrapper.get('[data-testid="voice-chat-model-gemini-live-1"]')
          .trigger('click')
        await flushPromises()

        expect(search.attributes('aria-activedescendant'))
          .toBe('voice-chat-option-gemini-live-1')

        await search.trigger('keydown', { key: 'Enter' })
        await flushPromises()

        expect(mocks.setVoiceChat)
          .toHaveBeenLastCalledWith({ model: 'gemini-live-1' })
        wrapper.unmount()
      })

      it('chooses a model with the arrow keys and Enter', async () => {
        const wrapper = await mountVoiceChat()
        const search = wrapper.get('[data-testid="models-picker-search"]')

        expect(search.attributes('aria-activedescendant'))
          .toBe('voice-chat-option-gpt-live-1_2')

        await search.trigger('keydown', { key: 'ArrowDown' })
        await flushPromises()

        expect(search.attributes('aria-activedescendant'))
          .toBe('voice-chat-option-gemini-live-1')

        await search.trigger('keydown', { key: 'Enter' })
        await flushPromises()

        expect(mocks.setVoiceChat)
          .toHaveBeenLastCalledWith({ model: 'gemini-live-1' })
        wrapper.unmount()
      })

      it('stops a voice sample when the picker closes', async () => {
        const pause = vi.fn()

        vi.stubGlobal('Audio', class extends EventTarget {
          play = async () => {}
          pause = pause
        })

        const wrapper = await mountVoiceChat()

        await wrapper.get('[data-testid="voice-chat-settings-sample"]')
          .trigger('click')
        await wrapper.setProps({ isOpen: false })

        expect(pause).toHaveBeenCalledOnce()
        wrapper.unmount()
        vi.unstubAllGlobals()
      })

      it('shows the models of a gateway, or says that it has none', async () => {
        const wrapper = await mountVoiceChat()

        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')
        await flushPromises()

        expect(wrapper.find(
          '[data-testid="voice-chat-model-vercel:openai/gpt-live-1.2"]',
        ).exists()).toBe(true)

        keyedProviderIds.value = ['openai', 'vercel-gateway', 'openrouter']
        await wrapper.get('[data-testid="models-picker-gateway-openrouter"]')
          .trigger('click')
        await flushPromises()

        expect(wrapper.get('[data-testid="models-picker-empty"]').text())
          .toContain('No voice chat models under OpenRouter.')
        wrapper.unmount()
      })
    })

    it('opens a gateway\'s voice list without a direct voice key',
      async () => {
        keyedProviderIds.value = ['vercel', 'vercel-gateway']

        const wrapper = await mountPanel({
          voiceInput: true,
          openInVoice: true,
        })

        expect(wrapper.find(
          '[data-testid="voice-model-vercel:openai/gpt-transcribe"]',
        ).exists()).toBe(true)
        expect(wrapper.get('[data-testid="models-picker-voice-banner"]')
          .text()).toContain('Choose a model under Vercel')

        wrapper.unmount()
      })

    it('clears the earlier filters when it turns on', async () => {
      const wrapper = await mountPanel({ voiceInput: true })

      await wrapper.get('[data-testid="models-picker-rail-google"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-voice-chip"]')
        .trigger('click')

      expect(wrapper.get('[data-testid="models-picker-rail-google"]')
        .attributes('aria-pressed')).toBe('false')
      expect(wrapper.find('[data-testid="voice-model-gpt-transcribe"]')
        .exists()).toBe(true)

      wrapper.unmount()
    })

    it('narrows voice models by the rail provider and search', async () => {
      const wrapper = await mountVoice()

      await wrapper.get('[data-testid="models-picker-rail-openai"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="voice-model-gemini-transcribe-1"]')
        .exists()).toBe(false)
      expect(wrapper.find('[data-testid="voice-model-automatic"]').exists())
        .toBe(false)

      await wrapper.get('input').setValue('gemini')

      expect(wrapper.find('[data-testid="voice-model-gemini-transcribe-1"]')
        .exists()).toBe(true)
      expect(wrapper.find('[data-testid="voice-model-gpt-transcribe"]')
        .exists()).toBe(false)

      wrapper.unmount()
    })

    it('shows a gateway\'s voice models with its vendor rail', async () => {
      const wrapper = await mountVoice()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')

      expect(wrapper.find(
        '[data-testid="voice-model-vercel:openai/gpt-transcribe"]',
      ).exists()).toBe(true)
      expect(wrapper.find('[data-testid="voice-model-gpt-transcribe"]')
        .exists()).toBe(false)
      expect(wrapper.find(
        '[data-testid="models-picker-gateway-provider-openai"]',
      ).exists()).toBe(true)

      await wrapper.get('[data-testid="models-picker-gateway-provider-openai"]')
        .trigger('click')

      expect(wrapper.find(
        '[data-testid="voice-model-vercel:google/gemini-3.5-transcribe"]',
      ).exists()).toBe(false)

      expect(wrapper.get('[data-testid="models-picker-voice-banner"]')
        .text()).toContain('Vercel')
      expect(wrapper.find('[data-testid="models-picker-gateway-banner"]')
        .exists()).toBe(false)
      expect(wrapper.find('[data-testid="models-picker-voice-exit"]')
        .exists()).toBe(false)

      await wrapper.get('[data-testid="models-picker-voice-chip"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="models-picker-voice-list"]')
        .exists()).toBe(false)
      expect(wrapper.find('[data-testid="models-picker-gateway-banner"]')
        .exists()).toBe(true)

      wrapper.unmount()
    })

    it('shortens the gateway name in the voice banner on a phone only',
      async () => {
        const settings = mocks.useUserSetting()

        keyedProviderIds.value = ['vercel', 'vercel-gateway']
        mocks.useUserSetting.mockReturnValue({
          ...settings,
          voiceInput: shallowRef({
            ...settings.voiceInput.value,
            model: 'vercel:openai/gpt-transcribe',
          }),
        })

        const wrapper = await mountVoice()

        await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
          .trigger('click')

        const name = wrapper.get(
          '[data-testid="models-picker-voice-banner"] span.truncate',
        )

        expect(name.text()).toBe('Vercel AI Gateway · voice input')
        expect(name.get('span').classes()).toContain('max-sm:sr-only')
        expect(name.get('span').text())
          .toBe('AI Gateway · voice input')

        wrapper.unmount()
      })

    it('names the gateways that match an empty direct search', async () => {
      const wrapper = await mountVoice()

      await wrapper.get('input').setValue('stt-3.7')

      expect(wrapper.find('[data-testid="models-picker-empty"]').exists())
        .toBe(true)
      expect(wrapper.get('[data-testid="voice-gateway-match-vercel"]')
        .text()).toContain('(1)')
      expect(wrapper.find('[data-testid="voice-gateway-match-cloudflare"]')
        .exists()).toBe(false)

      await wrapper.get('[data-testid="voice-gateway-match-vercel"]')
        .trigger('click')

      expect(wrapper.get('[data-testid="models-picker-voice-banner"]')
        .text()).toContain('Vercel')
      expect((wrapper.get('input').element as HTMLInputElement).value)
        .toBe('stt-3.7')
      expect(wrapper.find(
        '[data-testid="voice-model-vercel:assemblyai/stt-3.7"]',
      ).exists()).toBe(true)

      wrapper.unmount()
    })

    it('goes back to the direct voice models from a gateway', async () => {
      const wrapper = await mountVoice()

      await wrapper.get('[data-testid="models-picker-gateway-vercel"]')
        .trigger('click')
      await wrapper.get('[data-testid="models-picker-gateway-exit"]')
        .trigger('click')

      expect(wrapper.find('[data-testid="voice-model-gpt-transcribe"]')
        .exists()).toBe(true)
      expect(wrapper.find('[data-testid="models-picker-voice-exit"]')
        .exists()).toBe(true)

      wrapper.unmount()
    })

    it('keeps voice favorites apart from chat favorites', async () => {
      mocks.useUserSetting.mockReturnValue({
        ...mocks.useUserSetting(),
        favoriteVoiceModels: shallowRef<string[]>(['gpt-transcribe']),
      })

      const chat = await mountPanel({ voiceInput: true })

      expect(chat.find('[data-testid="models-picker-rail-favorites"]')
        .exists()).toBe(false)

      await chat.get('[data-testid="models-picker-voice-chip"]')
        .trigger('click')

      expect(chat.find('[data-testid="models-picker-rail-favorites"]')
        .exists()).toBe(true)

      await chat.get('[data-testid="voice-model-favorite-gemini-transcribe-1"]')
        .trigger('click')

      expect(mocks.toggleFavoriteVoiceModel)
        .toHaveBeenCalledWith('gemini-transcribe-1')

      chat.unmount()
    })

    it('opens on chat models again after it closes', async () => {
      const wrapper = await mountVoice()

      await wrapper.setProps({ isOpen: false })
      await wrapper.setProps({ isOpen: true })
      await (wrapper.vm as unknown as { prepareOpen: () => Promise<void> })
        .prepareOpen()
      await nextTick()

      expect(wrapper.find('[data-testid="models-picker-voice-list"]')
        .exists()).toBe(false)

      wrapper.unmount()
    })
  })

  it('emits close with focus restore on Escape', async () => {
    const wrapper = await mountPanel()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(wrapper.emitted('close')).toEqual([[{ restoreFocus: true }]])

    wrapper.unmount()
  })

  it('closes the open filter menu on the first Escape, itself on the next',
    async () => {
      const wrapper = await mountPanel()
      const trigger = wrapper.get(
        '[data-testid="models-picker-filter-trigger"]',
      )
      const menu = trigger.element.closest('details')!

      function pressEscape() {
        trigger.element.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }))
      }

      document.body.appendChild(wrapper.element)
      menu.open = true
      pressEscape()

      expect(menu.open).toBe(false)
      expect(wrapper.emitted('close')).toBeUndefined()

      pressEscape()

      expect(wrapper.emitted('close')).toEqual([[{ restoreFocus: true }]])

      wrapper.unmount()
    })

  it('ignores Escape while closed', async () => {
    const wrapper = await mountPanel({ isOpen: false })

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    expect(wrapper.emitted('close')).toBeUndefined()

    wrapper.unmount()
  })

  it('keeps the selected model highlighted when it opens again', async () => {
    const wrapper = await mountPanel({ selectedModelId: 'image-model' })
    const search = wrapper.get('[data-testid="models-picker-search"]')

    expect(search.attributes('aria-activedescendant'))
      .toBe('model-option-image-model')

    await (wrapper.vm as unknown as {
      prepareOpen: () => Promise<void>
    }).prepareOpen()
    await flushPromises()

    expect(search.attributes('aria-activedescendant'))
      .toBe('model-option-image-model')

    wrapper.unmount()
  })

  it('centers a selected model whose provider has no key', async () => {
    const boxes: Record<string, { top: number, height: number }> = {
      'model-option-openai-model': { top: 500, height: 40 },
      'models-picker-results': { top: 100, height: 400 },
    }
    const getBox = vi.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockImplementation(function (this: HTMLElement) {
      const box = boxes[this.id] ?? boxes[this.dataset.testid ?? '']
        ?? { top: 0, height: 0 }

      return DOMRect.fromRect({
        x: 0,
        y: box.top,
        width: 0,
        height: box.height,
      })
    })

    try {
      const wrapper = await mountPanel({ selectedModelId: 'openai-model' })

      await flushPromises()

      expect(wrapper.get('[data-testid="models-picker-results"]').element
        .scrollTop).toBeGreaterThan(0)

      wrapper.unmount()
    } finally {
      getBox.mockRestore()
    }
  })

  it('marks the selected provider row as selected', async () => {
    const wrapper = await mountPanel({ selectedModelId: 'image-model' })

    expect(wrapper.get('#model-option-image-model')
      .attributes('aria-selected')).toBe('true')
    expect(wrapper.get('#model-option-google-model')
      .attributes('aria-selected')).toBe('false')

    wrapper.unmount()
  })

  describe('sheet layout', () => {
    it('drops the popover chrome and lets the sheet own the height',
      async () => {
        const wrapper = await mountPanel({ layout: 'sheet' })
        const root = wrapper.get('div')

        expect(root.classes()).toEqual(
          expect.arrayContaining(['flex-1', 'min-h-0']),
        )
        expect(root.classes()).not.toContain('max-h-[var(--models-popover-height,60dvh)]')
        expect(root.classes()).not.toContain('shadow-xl')
        expect(wrapper.get('[data-testid="models-picker-results"]').classes())
          .toEqual(expect.arrayContaining(['overscroll-contain', 'min-h-0']))

        wrapper.unmount()
      })

    it('lets the popover list shrink, so it never covers the gateway row',
      async () => {
        const wrapper = await mountPanel()
        const results = wrapper.get('[data-testid="models-picker-results"]')
        const body = wrapper.get('[data-testid="models-picker-body"]')

        expect(results.classes()).toContain('min-h-0')
        expect(results.classes()).not.toContain('min-h-[14rem]')
        expect(body.classes()).toEqual(
          expect.arrayContaining(['min-h-0', 'before:h-56']),
        )

        wrapper.unmount()
      })

    it('keeps the popover chrome by default', async () => {
      const wrapper = await mountPanel()

      expect(wrapper.get('div').classes()).toEqual(
        expect.arrayContaining([
          'max-h-[var(--models-popover-height,60dvh)]',
          'shadow-xl',
        ]),
      )
      expect(wrapper.find('details.dropdown').exists()).toBe(true)
      expect(wrapper.find('[data-testid="models-picker-filter-section"]')
        .exists()).toBe(false)

      wrapper.unmount()
    })

    it('swaps the filter dropdown for an inline section', async () => {
      const wrapper = await mountPanel({ layout: 'sheet' })
      const toggle = wrapper.get(
        '[data-testid="models-picker-filter-trigger"]',
      )

      expect(wrapper.find('details.dropdown').exists()).toBe(false)
      expect(toggle.element.tagName).toBe('BUTTON')

      await toggle.trigger('click')
      await wrapper.get('[data-testid="models-picker-filter-chat"]')
        .trigger('click')

      expect(toggle.attributes('aria-controls')).toBe(
        wrapper.get('[data-testid="models-picker-filter-section"]')
          .attributes('id'),
      )
      expect(toggle.classes()).toContain('text-accent')
      expect(wrapper.find('[data-testid="models-picker-empty"]').exists())
        .toBe(false)

      wrapper.unmount()
    })

    it('keeps the memory picker Recommended toggle in place of filters',
      async () => {
        const wrapper = await mountPanel({
          layout: 'sheet',
          recommendedFilter: true,
          recommendedModelIds: ['google-model'],
        })

        expect(wrapper.find('[data-testid="models-picker-filter-trigger"]')
          .exists()).toBe(false)
        expect(wrapper.find('[data-testid="memory-picker-filter-all"]')
          .exists()).toBe(true)

        wrapper.unmount()
      })

    it('shows the keyboard highlight only while the search has focus',
      async () => {
        const wrapper = await mountPanel({ layout: 'sheet' })
        const search = wrapper.get('[data-testid="models-picker-search"]')

        expect(wrapper.find('#model-option-image-model > div')
          .classes()).not.toContain('bg-base-content/10')

        search.element.dispatchEvent(new FocusEvent('focusin', {
          bubbles: true,
        }))
        await search.setValue('image')

        expect(wrapper.find('#model-option-image-model > div')
          .classes()).toContain('bg-base-content/10')

        search.element.dispatchEvent(new FocusEvent('focusout', {
          bubbles: true,
        }))
        await nextTick()

        expect(wrapper.find('#model-option-image-model > div')
          .classes()).not.toContain('bg-base-content/10')

        wrapper.unmount()
      })

    it('leaves Escape to its host dialog', async () => {
      const wrapper = await mountPanel({ layout: 'sheet' })

      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

      expect(wrapper.emitted('close')).toBeUndefined()

      wrapper.unmount()
    })

    it('unwinds the detail, filters and search one Escape at a time',
      async () => {
        const wrapper = await mountPanel({ layout: 'sheet' })
        const panel = wrapper.vm as unknown as { handleEscape: () => boolean }

        await wrapper.get('[data-testid="models-picker-search"]')
          .setValue('google')
        await wrapper.get('[data-testid="models-picker-filter-trigger"]')
          .trigger('click')
        await wrapper.get('[data-testid="model-info-trigger"]')
          .trigger('click')

        expect(wrapper.find('[data-testid="model-detail-panel"]').exists())
          .toBe(true)

        expect(panel.handleEscape()).toBe(true)
        await nextTick()
        expect(wrapper.find('[data-testid="model-detail-panel"]').exists())
          .toBe(false)

        expect(panel.handleEscape()).toBe(true)
        await nextTick()
        expect(wrapper.find('[data-testid="models-picker-filter-section"]')
          .exists()).toBe(false)

        expect(panel.handleEscape()).toBe(true)
        await nextTick()
        expect(wrapper.get<HTMLInputElement>(
          '[data-testid="models-picker-search"]',
        ).element.value).toBe('')

        expect(panel.handleEscape()).toBe(false)

        wrapper.unmount()
      })
  })
})
