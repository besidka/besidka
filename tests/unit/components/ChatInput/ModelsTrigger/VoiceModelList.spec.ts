import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import VoiceModelList from '~/components/ChatInput/ModelsTrigger/VoiceModelList.vue'
import { listTranscriptionModels } from '#shared/utils/voice-input'
import type { TranscriptionModelEntry } from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  setVoiceInput: vi.fn(async () => true),
  successMessage: vi.fn(),
}))

const keyProviders = ref<string[]>(['openai'])
const voiceSettings = ref({
  model: null as string | null,
  language: null as string | null,
  holdSpace: null as boolean | null,
  noticeAckProviders: [] as string[],
  silenceNoticeSeen: false,
})

mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceInput: computed(() => voiceSettings.value),
    setVoiceInput: mocks.setVoiceInput,
  })
})
mockNuxtImport('useUserKeys', () => {
  return () => ({
    hasKeyForProvider: (providerId: string) => {
      return keyProviders.value.includes(providerId)
    },
    savedKeyProviderIds: computed(() => keyProviders.value),
  })
})
mockNuxtImport('useSuccessMessage', () => mocks.successMessage)

function entriesOf(gateway: string | null): TranscriptionModelEntry[] {
  return listTranscriptionModels(getProviders().providers).filter((entry) => {
    return entry.gateway === gateway
  })
}

function mountList(props: Record<string, unknown> = {}) {
  return mountSuspended(VoiceModelList, {
    props: {
      listboxId: 'voice-list',
      entries: entriesOf(null),
      favoriteIds: [],
      ...props,
    },
  })
}

describe('ChatInput ModelsTrigger VoiceModelList', () => {
  beforeEach(() => {
    keyProviders.value = ['openai']
    voiceSettings.value = {
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    }
    mocks.setVoiceInput.mockReset()
    mocks.setVoiceInput.mockResolvedValue(true)
    mocks.successMessage.mockReset()
  })

  it('has no Automatic row and marks nothing with several keys', async () => {
    keyProviders.value = ['openai', 'google']

    const wrapper = await mountList()

    expect(wrapper.find('[data-testid="voice-model-automatic"]').exists())
      .toBe(false)
    expect(wrapper.text()).not.toContain('Automatic')
    expect(wrapper.findAll('[aria-selected="true"]')).toHaveLength(0)
  })

  it('starts on the chosen model', async () => {
    keyProviders.value = ['openai', 'google']
    voiceSettings.value.model = 'gemini-transcribe-1'

    const wrapper = await mountList()

    expect(wrapper.emitted('highlight')!.at(-1))
      .toEqual(['voice-option-gemini-transcribe-1'])
  })

  it('shows the only keyed model as chosen', async () => {
    const wrapper = await mountList()

    expect(wrapper.get('[data-testid="voice-model-gpt-transcribe"]')
      .element.closest('li')?.getAttribute('aria-selected')).toBe('true')
  })

  it('does not let a model without its key be chosen', async () => {
    const wrapper = await mountList()
    const row = wrapper.get('[data-testid="voice-model-gemini-transcribe-1"]')

    expect(row.element.tagName).toBe('DIV')
    expect(row.element.closest('li')?.getAttribute('aria-disabled'))
      .toBe('true')
    expect(row.text()).toContain('Key required')
    expect(row.element.parentElement?.className)
      .not.toContain('hover:bg-base-content/5')

    await row.trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).not.toHaveBeenCalled()
  })

  it('shows the price per minute on the price badge', async () => {
    const wrapper = await mountList()
    const badge = wrapper.get('[data-testid="voice-model-price-gpt-transcribe"]')

    expect(badge.attributes('data-tooltip')).toBe('$0.0045 / minute')
    expect(badge.attributes('data-tooltip-side')).toBe('bottom')
    expect(badge.attributes('data-tooltip-soft')).toBeDefined()
    expect(badge.attributes('data-tooltip-tone')).toBe('success')
    expect(badge.classes()).not.toContain('tooltip')
  })

  it('opens the model details with price and languages', async () => {
    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-info-gpt-transcribe"]')
      .trigger('click')

    const detail = wrapper.get('[data-testid="voice-model-detail-gpt-transcribe"]')

    expect(detail.text()).toContain('$0.0045 / minute')
    expect(detail.text()).toContain('detected automatically')
    expect(wrapper.get('[data-testid="voice-model-info-gpt-transcribe"]')
      .classes()).toContain('hitslop')
  })

  it('shows the retirement day and the replacement of a model', async () => {
    const [first, second] = entriesOf(null)
    const entry = {
      ...first!,
      model: {
        ...first!.model,
        id: 'old-voice',
        retiredAt: '2999-03-01',
        replacedBy: first!.model.id,
      },
      id: 'old-voice',
    }
    const wrapper = await mountList({ entries: [entry, second] })

    await wrapper.get('[data-testid="voice-model-info-old-voice"]')
      .trigger('click')

    expect(wrapper.get('[data-testid="voice-model-retire-notice"]').text())
      .toBe('Scheduled to retire on March 1, 2999. '
        + `${first!.model.name} will replace it.`)
    expect(wrapper.find('[data-testid="voice-model-deprecated-notice"]')
      .exists()).toBe(false)
  })

  it('lists a retired model under Legacy and does not let it be chosen',
    async () => {
      const [first, second] = entriesOf(null)
      const entry = {
        ...first!,
        model: { ...first!.model, id: 'old-voice', retiredAt: '2020-03-01' },
        id: 'old-voice',
      }
      const wrapper = await mountList({ entries: [entry, second] })

      await wrapper.get('[data-testid="voice-model-info-old-voice"]')
        .trigger('click')

      expect(wrapper.text()).toContain('Legacy')
      expect(wrapper.get('[data-testid="voice-model-deprecated-notice"]')
        .text()).toContain('It was shut down on March 1, 2020.')
      expect(wrapper.get('[data-testid="voice-model-old-voice"]').element
        .tagName).toBe('DIV')
    })

  it('saves the chosen model and confirms it', async () => {
    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-gpt-transcribe"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'gpt-transcribe',
    })
    expect(mocks.successMessage)
      .toHaveBeenCalledWith('Voice input now uses GPT Transcribe')
    expect(wrapper.emitted('selected')).toHaveLength(1)
  })

  it('stays open when saving fails', async () => {
    keyProviders.value = ['openai', 'google']
    mocks.setVoiceInput.mockResolvedValue(false)

    const wrapper = await mountList()

    await wrapper.get('[data-testid="voice-model-gemini-transcribe-1"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'gemini-transcribe-1',
    })
    expect(wrapper.emitted('selected')).toBeUndefined()
  })

  it('saves a gateway model with its route and names the gateway', async () => {
    keyProviders.value = ['openai', 'vercel-gateway']

    const wrapper = await mountList({
      entries: entriesOf('vercel'),
    })

    await wrapper.get('[data-testid="voice-model-vercel:openai/gpt-transcribe"]')
      .trigger('click')
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'vercel:openai/gpt-transcribe',
    })
    expect(mocks.successMessage.mock.calls[0]![0]).toContain('via Vercel')
  })

  it('colors the language chip by how many languages a model knows', async () => {
    keyProviders.value = ['openrouter']

    const wrapper = await mountList({ entries: entriesOf('openrouter') })
    const many = wrapper.get(
      '[data-testid="voice-model-languages-openrouter:openai/whisper-large-v3-turbo"]',
    )
    const unknown = wrapper.get(
      '[data-testid="voice-model-languages-openrouter:meta/muse-voice-transcribe-1.0"]',
    )

    expect(many.attributes('data-tier')).toBe('many')
    expect(many.classes()).toEqual(
      expect.arrayContaining(['capability-chip', 'text-success']),
    )
    expect(unknown.attributes('data-tier')).toBe('unknown')
    expect(many.attributes('data-tooltip-tone')).toBe('success')
    expect(unknown.attributes('data-tooltip'))
      .toBe('Language count not published')
    expect(unknown.attributes('data-tooltip-tone')).toBeUndefined()
  })

  it('lists favorites first and toggles one', async () => {
    const wrapper = await mountList({ favoriteIds: ['deepseek-asr'] })

    expect(wrapper.text()).toContain('Favorites')
    expect(wrapper.text()).toContain('Other models')

    const favorite = wrapper.get(
      '[data-testid="voice-model-favorite-deepseek-asr"]',
    )

    expect(favorite.attributes('aria-pressed')).toBe('true')
    expect(favorite.classes()).toContain('hitslop')

    await wrapper.get('[data-testid="voice-model-favorite-gpt-transcribe"]')
      .trigger('click')

    expect(wrapper.emitted('toggleFavorite')).toEqual([['gpt-transcribe']])
  })

  it('offers to clear filters when nothing matches', async () => {
    const wrapper = await mountList({
      entries: [],
      hasActiveFilters: true,
      emptyMessage: 'No models match the selected filters.',
    })

    expect(wrapper.text()).toContain('No models match the selected filters.')

    await wrapper.get('[data-testid="models-picker-clear-filters"]')
      .trigger('click')

    expect(wrapper.emitted('clearFilters')).toHaveLength(1)
  })

  it('moves the highlight with the keyboard and chooses with Enter', async () => {
    keyProviders.value = ['openai', 'google']

    const wrapper = await mountList()
    const list = wrapper.vm as unknown as {
      moveHighlight: (step: number) => void
      selectHighlighted: () => void
    }

    expect(wrapper.emitted('highlight')!.at(-1)).toEqual([null])

    list.selectHighlighted()
    await flushPromises()

    expect(mocks.setVoiceInput).not.toHaveBeenCalled()

    list.moveHighlight(1)
    await flushPromises()

    expect(wrapper.emitted('highlight')!.at(-1))
      .toEqual(['voice-option-gemini-transcribe-1'])

    list.moveHighlight(1)
    await flushPromises()
    list.selectHighlighted()
    await flushPromises()

    expect(mocks.setVoiceInput).toHaveBeenCalledWith({
      model: 'gemini-3.5-transcribe',
    })
  })
})
