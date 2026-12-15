import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import QuickSettingsModal from '../../../../app/components/QuickSettings/Modal.client.vue'

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}))

const imageTransformLimitTotal = shallowRef<number | null>(100)
const hasVoiceKey = shallowRef<boolean>(false)

mockNuxtImport('useFeature', () => {
  return () => computed(() => ({
    enabled: true,
    active: true,
    variant: null,
  }))
})
mockNuxtImport('useVoiceInputKeys', () => {
  return () => ({
    isKeysLoaded: computed(() => true),
    keyedProviders: computed(() => hasVoiceKey.value ? ['openai'] : []),
    keyedRoutes: computed(() => hasVoiceKey.value ? ['openai'] : []),
    hasVoiceKey: computed(() => hasVoiceKey.value),
    hasDirectVoiceKey: computed(() => hasVoiceKey.value),
    canChooseAutomatic: computed(() => false),
    isRouteKeyed: (route: string) => {
      return hasVoiceKey.value && route === 'openai'
    },
    selectedModelId: computed(() => {
      return hasVoiceKey.value ? 'gpt-transcribe' : null
    }),
  })
})

mockNuxtImport('$fetch', () => fetchMock)

mockNuxtImport('useUserSetting', () => {
  return () => ({
    stepsExpanded: shallowRef(false),
    stepsAutoHide: shallowRef(true),
    setStepsExpanded: () => undefined,
    setStepsAutoHide: () => undefined,
    imageUploadPreferences: computed(() => ({
      format: 'webp',
      maxWidth: 1600,
      quality: 85,
    })),
    isSettingsLoaded: computed(() => true),
    setImageUploadPreferences: vi.fn(async () => true),
    voiceInput: computed(() => ({
      model: null,
      language: null,
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    })),
    setVoiceInput: vi.fn(async () => true),
  })
})

function mountModal() {
  return mountSuspended(QuickSettingsModal, { attachTo: document.body })
}

async function openModal(
  options: Parameters<ReturnType<typeof useQuickSettingsModal>['open']>[0]
    = {},
) {
  useQuickSettingsModal().open(options)
  await flushPromises()
}

function dialog(): HTMLDialogElement {
  return document.querySelector<HTMLDialogElement>(
    '[data-testid="quick-settings-modal"]',
  )!
}

describe('QuickSettings/Modal.client', () => {
  beforeEach(() => {
    imageTransformLimitTotal.value = 100
    hasVoiceKey.value = false
    useState('quick-settings:is-open').value = false
    useState('image-uploads:policy').value = null
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => ({
      policy: {
        tier: 'vip',
        maxStorageBytes: 1,
        maxFilesPerMessage: 10,
        maxMessageFilesBytes: 1,
        fileRetentionDays: null,
        imageTransformLimitTotal: imageTransformLimitTotal.value,
        imageTransformUsedTotal: 0,
      },
      globalTransformRemainingMonth: 500,
    }))
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function (this: HTMLDialogElement) {
        this.setAttribute('open', '')
      })
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(function (this: HTMLDialogElement) {
        this.removeAttribute('open')
        this.dispatchEvent(new Event('close'))
      })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('opens with Steps and Image uploads and loads the policy', async () => {
    const wrapper = await mountModal()

    await openModal()

    expect(dialog().open).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/files/policy')
    expect(document.querySelector('[data-section="steps"]')).not.toBeNull()
    expect(document.querySelector('[data-section="image-uploads"]'))
      .not.toBeNull()
    expect(document.querySelector(
      '[data-testid="image-upload-preset-balanced"]:checked',
    )).not.toBeNull()

    wrapper.unmount()
  })

  it('shows Voice input only with an OpenAI or Google key', async () => {
    await mountModal()
    await openModal()

    expect(dialog().querySelector('[data-section="voice-input"]')).toBeNull()

    hasVoiceKey.value = true
    await flushPromises()

    expect(dialog().querySelector('[data-section="voice-input"]'))
      .not.toBeNull()
  })

  it('leaves Image uploads out without transforms in the plan', async () => {
    imageTransformLimitTotal.value = 0

    const wrapper = await mountModal()

    await openModal()

    expect(document.querySelector('[data-section="steps"]')).not.toBeNull()
    expect(document.querySelector('[data-section="image-uploads"]'))
      .toBeNull()

    wrapper.unmount()
  })

  it('focuses the first control when opened from the keyboard', async () => {
    const wrapper = await mountModal()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await openModal()

    expect(document.activeElement).toBe(document.querySelector(
      '[data-testid="steps-expanded-toggle"]',
    ))

    wrapper.unmount()
  })

  it('gives focus back to the element that opened it', async () => {
    const opener = document.createElement('button')

    document.body.append(opener)

    const wrapper = await mountModal()

    await openModal({ returnFocusTo: opener })
    document.querySelector<HTMLButtonElement>(
      '[data-testid="quick-settings-close"]',
    )!.click()
    await flushPromises()

    expect(dialog().open).toBe(false)
    expect(useQuickSettingsModal().isOpen.value).toBe(false)
    expect(document.activeElement).toBe(opener)

    wrapper.unmount()
  })
})
