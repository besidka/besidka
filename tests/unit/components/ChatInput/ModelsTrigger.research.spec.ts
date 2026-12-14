import { shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import ModelsTrigger from '../../../../app/components/ChatInput/ModelsTrigger.vue'

const mocks = vi.hoisted(() => ({
  useUserSetting: vi.fn(() => ({
    favoriteModels: shallowRef<string[]>([]),
    toggleFavoriteModel: vi.fn(),
  })),
}))

mockNuxtImport('useUserSetting', () => mocks.useUserSetting)

mockNuxtImport('useMediaQuery', () => {
  return () => isPopoverLayout
})

const isPopoverLayout = shallowRef<boolean>(true)

async function openPicker() {
  const wrapper = await mountSuspended(ModelsTrigger, {
    props: {
      isWebSearchEnabled: false,
      isReasoningEnabled: false,
    },
  })

  await wrapper.get('[data-testid="current-model-trigger"]').trigger('click')
  await flushPromises()

  return wrapper
}

function findModelButton(wrapper: VueWrapper, modelName: string) {
  return wrapper.findAll('button').find((button) => {
    return button.attributes('aria-label') === `Choose ${modelName}`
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

  it('renders the deep research badge and cost/time tooltip for a research model', async () => {
    const wrapper = await openPicker()
    const researchButton = findModelButton(wrapper, 'Gemini Deep Research')

    expect(researchButton).toBeTruthy()

    const badge = researchButton?.find('[data-tip="Deep research"]')

    expect(badge?.exists()).toBe(true)
    expect(badge?.classes()).toContain('capability-chip')
    expect(badge?.classes()).toContain('text-success')
    expect(badge?.classes()).not.toContain('bg-success/15')
    expect(badge?.classes()).not.toContain('bg-success-content')
    expect(
      researchButton
        ?.get('[data-testid="model-price-tier"]')
        .attributes('data-tip'),
    ).toBe('$1–3 / task · under 20 min')
  })

  it('shows the input/output token price tip for a regular model', async () => {
    const wrapper = await openPicker()
    const regularButton = findModelButton(wrapper, 'GPT-5.4')

    expect(
      regularButton
        ?.get('[data-testid="model-price-tier"]')
        .attributes('data-tip'),
    ).toBe('from $2.50 / from $15.00')
    expect(
      regularButton?.find('[data-tip="Deep research"]').exists(),
    ).toBe(false)
  })

  it('narrows the list to a single category through the filter dropdown', async () => {
    const wrapper = await openPicker()

    expect(findModelButton(wrapper, 'GPT-5.4')).toBeTruthy()

    await wrapper.get('[data-testid="models-picker-filter-research"]')
      .trigger('click')

    expect(findModelButton(wrapper, 'GPT-5.4')).toBeUndefined()
    expect(findModelButton(wrapper, 'Gemini Deep Research')).toBeTruthy()
  })

  it('narrows the list to vision-capable models through the filter dropdown', async () => {
    const wrapper = await openPicker()

    expect(findModelButton(wrapper, 'GPT-5.4')).toBeTruthy()
    expect(findModelButton(wrapper, 'Qwen3.7 Max')).toBeTruthy()

    await wrapper.get('[data-testid="models-picker-filter-trigger"]')
      .trigger('click')
    await wrapper.get('[data-testid="models-picker-filter-vision"]')
      .trigger('click')

    expect(findModelButton(wrapper, 'GPT-5.4')).toBeTruthy()
    expect(findModelButton(wrapper, 'Qwen3.7 Max')).toBeUndefined()
  })

  it('narrows the list to a single provider through the rail', async () => {
    const wrapper = await openPicker()

    await wrapper.get('[data-testid="models-picker-rail-openai"]')
      .trigger('click')

    expect(findModelButton(wrapper, 'GPT-5.4')).toBeTruthy()
    expect(findModelButton(wrapper, 'Gemini 3.5 Flash Lite')).toBeUndefined()

    await wrapper.get('[data-testid="models-picker-rail-openai"]')
      .trigger('click')

    expect(findModelButton(wrapper, 'Gemini 3.5 Flash Lite')).toBeTruthy()
  })
})
