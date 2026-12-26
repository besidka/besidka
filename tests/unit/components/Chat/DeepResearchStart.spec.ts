import {
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import type {
  CustomResearchEstimateResponse,
  CustomResearchStartOptions,
  ResearchSettings,
} from '#shared/types/research-custom.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { getResearchCaps } from '#shared/utils/research-custom'
import DeepResearchStart from '../../../../app/components/Chat/DeepResearchStart.vue'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  gateway: undefined as string | undefined,
  isMaxActive: true,
  hasExaKey: true,
  hasNativeSearch: false,
  isNativeSearchHosted: true,
  reasoningLevel: null as ReasoningLevel | null,
}))

const research = shallowRef<ResearchSettings>({
  preset: 'standard',
  searchProvider: null,
})

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useFeature', () => () => {
  return computed(() => ({
    enabled: mocks.isMaxActive,
    active: mocks.isMaxActive,
    variant: null,
  }))
})
mockNuxtImport('useUserSetting', () => () => ({
  research: computed(() => research.value),
  setResearch: (patch: Partial<ResearchSettings>) => {
    research.value = { ...research.value, ...patch }
  },
}))
mockNuxtImport('useUserKeys', () => () => ({
  hasKeyForProvider: (providerId: string) => {
    return mocks.hasExaKey && providerId === 'exa'
  },
}))
mockNuxtImport('useSelectedModelInfo', () => () => ({
  name: computed(() => 'DeepSeek V4.1 Flash'),
  iconProviderId: computed(() => 'deepseek'),
}))
mockNuxtImport('useComposerDeepResearch', () => () => ({
  hasNativeSearch: computed(() => mocks.hasNativeSearch),
  isNativeSearchHosted: computed(() => mocks.isNativeSearchHosted),
  isReasoningToggle: computed(() => false),
  resolveReasoning: () => mocks.reasoningLevel,
  modelRequest: computed(() => ({
    model: 'deepseek-flash',
    ...(mocks.gateway ? { gateway: mocks.gateway } : {}),
  })),
}))

function createEstimate(
  overrides: Partial<CustomResearchEstimateResponse> = {},
): CustomResearchEstimateResponse {
  return {
    preset: 'standard',
    searchProvider: 'exa',
    availableSearchProviders: ['exa'],
    caps: getResearchCaps('standard', 'exa'),
    estimate: {
      lowUsd: 0.21,
      highUsd: 0.38,
      searchUsd: 0.17,
      inputTokens: { low: 1, high: 2 },
      outputTokens: { low: 1, high: 2 },
    },
    suggestedCostCapUsd: 0.5,
    minCostCapUsd: 0.12,
    ...overrides,
  }
}

async function mountCard(props: {
  chatSlug?: string
  isSubmitting?: boolean
  lastOptions?: CustomResearchStartOptions
  reasoning?: ReasoningLevel
} = {}) {
  const wrapper = await mountSuspended(DeepResearchStart, {
    props: { topic: 'Bees', answers: [], ...props },
  })

  await flushPromises()

  return wrapper
}

enableAutoUnmount(afterEach)

describe('Chat/DeepResearchStart', () => {
  beforeEach(() => {
    mocks.fetch.mockReset().mockResolvedValue(createEstimate())
    mocks.gateway = undefined
    mocks.isMaxActive = true
    mocks.hasExaKey = true
    mocks.hasNativeSearch = false
    mocks.isNativeSearchHosted = true
    mocks.reasoningLevel = null
    research.value = { preset: 'standard', searchProvider: null }
  })

  it('names the chat, whose end is part of the price', async () => {
    await mountCard({ chatSlug: 'chat-1' })

    expect(mocks.fetch.mock.calls[0]?.[1].body.chatSlug).toBe('chat-1')
  })

  it('shows the price, the time and the limit before the start', async () => {
    const wrapper = await mountCard()

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/chats/research/estimate',
      expect.objectContaining({
        method: 'POST',
        body: {
          model: 'deepseek-flash',
          preset: 'standard',
          searchProvider: 'exa',
          topic: 'Bees',
          answers: [],
        },
      }),
    )
    expect(wrapper.get('[data-testid="research-start-estimate"]').text())
      .toBe('$0.21 to $0.38')
    expect(wrapper.text()).toContain('Up to 12 minutes')
    expect(
      wrapper.get<HTMLInputElement>('[data-testid="research-start-cap"]')
        .element.value,
    ).toBe('0.50')
    expect(wrapper.get('[data-testid="research-start-submit"]').text())
      .toBe('Start research, up to $0.50')
  })

  it('starts with what the user accepted', async () => {
    mocks.gateway = 'openrouter'

    const wrapper = await mountCard()

    await wrapper.get('[data-testid="research-start-cap"]').setValue('0,75')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('start')).toEqual([[{
      gateway: 'openrouter',
      preset: 'standard',
      searchProvider: 'exa',
      costCapUsd: 0.75,
    }]])
  })

  it('shows, prices and sends the reasoning of the input', async () => {
    mocks.reasoningLevel = 'high'

    const wrapper = await mountCard({ reasoning: 'high' })

    expect(wrapper.get('[data-testid="research-start-reasoning"]').text())
      .toBe('High')
    expect(wrapper.text()).toContain('Up to 18 minutes')
    expect(mocks.fetch.mock.calls[0]![1].body.reasoning).toBe('high')

    mocks.reasoningLevel = 'medium'
    await wrapper.setProps({ reasoning: 'medium' })
    await flushPromises()

    expect(mocks.fetch).toHaveBeenCalledTimes(2)
    expect(mocks.fetch.mock.calls[1]![1].body.reasoning).toBe('medium')

    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('start')![0]![0])
      .toMatchObject({ reasoning: 'medium' })
  })

  it('says when the model cannot turn its reasoning off', async () => {
    mocks.reasoningLevel = 'low'

    const wrapper = await mountCard({ reasoning: 'off' })

    expect(wrapper.get('[data-testid="research-start-reasoning"]').text())
      .toBe('Low, Off is not available here')
  })

  it('has no reasoning row for a model without a choice', async () => {
    const wrapper = await mountCard({ reasoning: 'high' })

    expect(wrapper.find('[data-testid="research-start-reasoning"]').exists())
      .toBe(false)
  })

  it('keeps the limit of a start that failed', async () => {
    const lastOptions = {
      preset: 'standard' as const,
      searchProvider: 'exa' as const,
      costCapUsd: 0.75,
    }
    const kept = await mountCard({ lastOptions })
    const changed = await mountCard({
      lastOptions: { ...lastOptions, preset: 'quick' },
    })
    const readCap = (wrapper: typeof kept) => {
      return wrapper
        .get<HTMLInputElement>('[data-testid="research-start-cap"]')
        .element.value
    }

    expect(readCap(kept)).toBe('0.75')
    expect(readCap(changed)).toBe('0.50')
  })

  it('refuses a limit below what the research needs', async () => {
    const wrapper = await mountCard()

    await wrapper.get('[data-testid="research-start-cap"]').setValue('0.01')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.get('[data-testid="research-start-cap-note"]').text())
      .toContain('Set at least $0.12')
    expect(
      wrapper.get('[data-testid="research-start-submit"]')
        .attributes('disabled'),
    ).toBeDefined()
    expect(wrapper.emitted('start')).toBeUndefined()
  })

  it('asks for a new estimate when the number of sources changes',
    async () => {
      const wrapper = await mountCard()

      await wrapper.get('[data-testid="research-preset-quick"]')
        .trigger('change')
      await flushPromises()

      expect(research.value.preset).toBe('quick')
      expect(mocks.fetch).toHaveBeenCalledTimes(2)
      expect(mocks.fetch.mock.calls[1]?.[1].body.preset).toBe('quick')
      expect(wrapper.text()).toContain('Up to 9 minutes')
    },
  )

  it('hides the maximum without its feature', async () => {
    mocks.isMaxActive = false
    research.value = { preset: 'max', searchProvider: null }

    const wrapper = await mountCard()

    expect(wrapper.find('[data-testid="research-preset-max"]').exists())
      .toBe(false)
    expect(mocks.fetch.mock.calls[0]?.[1].body.preset).toBe('standard')
  })

  it('lets the user choose the search only when both keys exist', async () => {
    const single = await mountCard()

    expect(single.find('[data-testid="research-start-search"]').text())
      .toBe('Exa')

    mocks.fetch.mockResolvedValue(createEstimate({
      availableSearchProviders: ['exa', 'brave'],
    }))

    const both = await mountCard()

    expect(both.find('[data-testid="research-start-search"]').exists())
      .toBe(false)

    await both.get('[data-testid="research-search-brave"]').trigger('change')
    await flushPromises()

    expect(mocks.fetch.mock.lastCall?.[1].body.searchProvider).toBe('brave')
    expect(both.text()).not.toContain('Exa may use the search queries')
  })

  it('uses the search of the model when no search key exists', async () => {
    mocks.hasExaKey = false
    mocks.hasNativeSearch = true
    mocks.fetch.mockResolvedValue(createEstimate({
      searchProvider: 'native',
      availableSearchProviders: ['native'],
    }))

    const wrapper = await mountCard()

    expect(wrapper.get('[data-testid="research-start-search"]').text())
      .toBe('Model\'s built-in search')
    expect(wrapper.get('[data-testid="research-start-cap-note"]').text())
      .toContain('approximate')

    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('start')?.[0]?.[0])
      .toMatchObject({ searchProvider: 'native' })
  })

  it('keeps the exact limit when Besidka runs each search', async () => {
    mocks.hasExaKey = false
    mocks.hasNativeSearch = true
    mocks.isNativeSearchHosted = false
    mocks.fetch.mockResolvedValue(createEstimate({
      searchProvider: 'native',
      availableSearchProviders: ['native'],
    }))

    const wrapper = await mountCard()

    expect(wrapper.get('[data-testid="research-start-cap-note"]').text())
      .not.toContain('approximate')
  })

  it('offers the search of the model next to a saved key', async () => {
    mocks.hasNativeSearch = true
    mocks.fetch.mockResolvedValue(createEstimate({
      availableSearchProviders: ['exa', 'native'],
    }))

    const wrapper = await mountCard()

    expect(
      wrapper.get<HTMLInputElement>('[data-testid="research-search-exa"]')
        .element.checked,
    ).toBe(true)

    await wrapper.get('[data-testid="research-search-native"]').setValue()
    await flushPromises()

    expect(mocks.fetch.mock.lastCall?.[1].body.searchProvider).toBe('native')
  })

  it.each([
    { isHosted: true, text: 'only a time limit' },
    { isHosted: false, text: 'only limits of searches, pages and time' },
  ])(
    'promises only what holds without a price (hosted: $isHosted)',
    async ({ isHosted, text }) => {
      mocks.hasExaKey = false
      mocks.hasNativeSearch = true
      mocks.isNativeSearchHosted = isHosted
      mocks.fetch.mockResolvedValue(createEstimate({
        searchProvider: 'native',
        availableSearchProviders: ['native'],
        estimate: {
          lowUsd: null,
          highUsd: null,
          searchUsd: null,
          inputTokens: { low: 1, high: 2 },
          outputTokens: { low: 1, high: 2 },
        },
        suggestedCostCapUsd: null,
      }))

      const wrapper = await mountCard()

      expect(wrapper.text()).toContain(text)
    },
  )

  it('starts without a limit when the price is unknown', async () => {
    mocks.fetch.mockResolvedValue(createEstimate({
      estimate: {
        lowUsd: null,
        highUsd: null,
        searchUsd: null,
        inputTokens: { low: 1, high: 2 },
        outputTokens: { low: 1, high: 2 },
      },
      suggestedCostCapUsd: null,
    }))

    const wrapper = await mountCard()

    expect(wrapper.find('[data-testid="research-start-cap"]').exists())
      .toBe(false)
    expect(wrapper.text()).toContain('The price of this research is unknown')
    expect(wrapper.text()).toContain('it has no cost limit')

    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('start')?.[0]).toEqual([
      expect.objectContaining({ costCapUsd: null }),
    ])
  })

  it('offers another try when the estimate fails', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('No key'))

    const wrapper = await mountCard()

    expect(wrapper.find('[data-testid="research-start-error"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="research-start-submit"]').exists())
      .toBe(false)

    await wrapper.get('[data-testid="research-start-retry"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="research-start-error"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="research-start-submit"]').exists())
      .toBe(true)
  })

  it('cannot be started twice and can be canceled', async () => {
    const wrapper = await mountCard({ isSubmitting: true })

    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('start')).toBeUndefined()

    await wrapper.setProps({ isSubmitting: false })
    await wrapper.get('[data-testid="research-start-cancel"]')
      .trigger('click')

    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })
})
