import type { ClientFeaturesPayload } from '#shared/types/features.d'
import type { ModelSelection } from '#shared/types/model-selection.d'
import { toAllowedModelKey } from '#shared/utils/allowed-models'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useFeatures } from '../../../../app/composables/features'
import Banner from '../../../../app/components/FreeModels/Banner.client.vue'

const HAIKU = 'claude-haiku-5-5'
const SONNET = 'claude-sonnet-5-6'
const GATEWAY_MODEL = {
  gatewayId: 'openrouter' as const, modelId: 'openai/gpt-5',
}
const GATEWAY_KEY = toAllowedModelKey(GATEWAY_MODEL)

const keyIds = ref<string[] | null>([])
const isReady = ref<boolean>(true)
const isSettingsLoaded = ref<boolean>(true)
const dismissedOfferIds = ref<number[]>([])
const legalNotice = ref<object | null>(null)
const forbidden = ref<string[]>([])
const selection = ref<ModelSelection>({
  source: 'provider', modelId: 'gpt-5.4-mini',
})
const dismissOffer = vi.fn()

mockNuxtImport('useUserKeys', () => () => ({
  savedKeyProviderIds: keyIds,
  hasKeyForProvider: (id: string) => keyIds.value?.includes(id) === true,
}))
mockNuxtImport('useSpaceId', () => () => ref(null))
mockNuxtImport('useSpacePolicy', () => () => ({
  isModelAllowed: ({ modelId }: { modelId: string }) => {
    return !forbidden.value.includes(modelId)
  },
}))
mockNuxtImport('useStarterModelReadiness', () => () => ({ isReady }))
mockNuxtImport('useUserSetting', () => () => ({
  isSettingsLoaded, dismissedOfferIds, dismissOffer,
}))
mockNuxtImport('useLegalNoticeBanner', () => () => ({ notice: legalNotice }))
mockNuxtImport('useUserModel', () => () => ({ selection }))

function setOffers(
  offers: { offerId: number, modelKeys: string[], endsOn?: string }[],
) {
  useFeatures().features.value = {
    freeModels: { chat: offers.flatMap(({ modelKeys }) => modelKeys) },
    freeModelBanners: offers.map((offer) => {
      return { startsOn: null, endsOn: null, ...offer }
    }),
    spaces: [],
  } as unknown as ClientFeaturesPayload
}

async function mountBanner() {
  const wrapper = await mountSuspended(Banner)
  const find = (testId: string) => wrapper.find(`[data-testid="${testId}"]`)

  return {
    text: () => {
      const banner = find('free-models-banner')

      return banner.exists()
        ? banner.find('[role="status"] > span.flex-1').text().replace(/\s+/g, ' ')
        : null
    },
    tryButton: () => find('free-models-banner-try'),
    close: async () => {
      await find('notice-banner-dismiss').trigger('click')
      await flushPromises()
    },
  }
}

enableAutoUnmount(afterEach)

describe('FreeModelsBanner', () => {
  beforeEach(() => {
    clearNuxtState('notice-banner:is-closed')
    keyIds.value = []
    isReady.value = true
    isSettingsLoaded.value = true
    dismissedOfferIds.value = []
    legalNotice.value = null
    forbidden.value = []
    selection.value = { source: 'provider', modelId: 'gpt-5.4-mini' }
    dismissOffer.mockReset()
    setOffers([{ offerId: 7, modelKeys: [HAIKU], endsOn: '2027-01-31' }])
  })

  afterEach(() => {
    useFeatures().features.value = null
  })

  it('names the model and its last day', async () => {
    const banner = await mountBanner()

    expect(banner.text()).toBe(
      'Claude Haiku 5.5 is free here until Jan 31, 2027. No key needed. '
      + 'Enjoy! Try it',
    )
  })

  it.each<[string, () => void]>([
    ['the keys load', () => {
      keyIds.value = null
    }],
    ['the settings load', () => {
      isSettingsLoaded.value = false
    }],
    ['the model of the chat is settled', () => {
      isReady.value = false
    }],
    ['a legal notice shows', () => {
      legalNotice.value = {}
    }],
  ])('waits while %s', async (_name, change) => {
    change()

    const banner = await mountBanner()

    expect(banner.text()).toBeNull()
  })

  it('is not there for a person whose key pays', async () => {
    keyIds.value = ['anthropic']

    const banner = await mountBanner()

    expect(banner.text()).toBeNull()
  })

  it('leaves out a model that the space does not allow', async () => {
    setOffers([{ offerId: 7, modelKeys: [HAIKU, SONNET] }])
    forbidden.value = [HAIKU]

    const banner = await mountBanner()

    expect(banner.text()).toContain('Claude Sonnet 5.6 is free here right now')
  })

  it('selects a model only after the click', async () => {
    setOffers([{ offerId: 7, modelKeys: [HAIKU, SONNET] }])

    const banner = await mountBanner()

    expect(selection.value.modelId).toBe('gpt-5.4-mini')
    expect(banner.tryButton().text()).toBe('Try Claude Haiku 5.5')

    await banner.tryButton().trigger('click')
    await flushPromises()

    expect(selection.value).toEqual({ source: 'provider', modelId: HAIKU })
    expect(dismissOffer).toHaveBeenCalledWith(7)
    expect(banner.text()).toBeNull()
  })

  it('selects a model of a gateway', async () => {
    setOffers([{ offerId: 7, modelKeys: [GATEWAY_KEY] }])

    const banner = await mountBanner()

    expect(banner.text()).toContain('openai/gpt-5 is free here')

    await banner.tryButton().trigger('click')

    expect(selection.value).toEqual({ source: 'gateway', ...GATEWAY_MODEL })
  })

  it('has no button while the chat uses a model of the offer', async () => {
    selection.value = { source: 'provider', modelId: HAIKU }

    const banner = await mountBanner()

    expect(banner.text()).toContain('Claude Haiku 5.5 is free here')
    expect(banner.tryButton().exists()).toBe(false)
  })

  it('shows the next offer only after another page load', async () => {
    setOffers([
      { offerId: 7, modelKeys: [HAIKU] },
      { offerId: 8, modelKeys: [SONNET] },
    ])

    const banner = await mountBanner()

    await banner.close()

    expect(dismissOffer).toHaveBeenCalledWith(7)
    expect(banner.text()).toBeNull()

    dismissedOfferIds.value = [7]
    clearNuxtState('notice-banner:is-closed')

    const nextBanner = await mountBanner()

    expect(nextBanner.text()).toContain('Claude Sonnet 5.6')
  })
})
