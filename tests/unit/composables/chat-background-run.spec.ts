import type { BackgroundRunView } from '#shared/types/background-tasks.d'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, shallowRef } from 'vue'
import {
  useChatBackgroundRun,
} from '../../../app/composables/chat-background-run'

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }))
const isFeatureActive = shallowRef<boolean>(true)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useFeature', () => {
  return () => computed(() => ({
    enabled: isFeatureActive.value,
    active: isFeatureActive.value,
    variant: null,
  }))
})

function createRun(
  overrides: Partial<BackgroundRunView> = {},
): BackgroundRunView {
  return {
    id: 'run-1',
    status: 'running',
    reason: null,
    messageId: 'assistant-1',
    round: 2,
    costLimitUsd: 2,
    error: null,
    ...overrides,
  }
}

describe('useChatBackgroundRun', () => {
  const setMessages = vi.fn()
  let serverRun: BackgroundRunView | null
  let isStreaming: boolean

  function create(initialRun: BackgroundRunView | null = null) {
    return useChatBackgroundRun({
      chatSlug: 'slug-1',
      initialRun,
      isStreaming: () => isStreaming,
      setMessages,
    })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    isFeatureActive.value = true
    isStreaming = false
    serverRun = createRun()
    setMessages.mockReset()
    mocks.fetch.mockReset().mockImplementation(async (url: string) => {
      return url.endsWith('/background-run')
        ? { run: serverRun }
        : { messages: [{ id: 'm', role: 'assistant', parts: [] }] }
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('follows a run and loads the messages after each round', async () => {
    const background = create(createRun())

    background.start()
    await vi.advanceTimersByTimeAsync(5_000)

    expect(setMessages).not.toHaveBeenCalled()

    serverRun = createRun({ round: 3 })
    await vi.advanceTimersByTimeAsync(5_000)

    expect(setMessages).toHaveBeenCalledOnce()

    serverRun = createRun({ round: 3, status: 'needs-approval' })
    await vi.advanceTimersByTimeAsync(5_000)

    expect(setMessages).toHaveBeenCalledTimes(2)
    expect(background.isActive.value).toBe(false)

    const callCount = mocks.fetch.mock.calls.length

    await vi.advanceTimersByTimeAsync(30_000)

    expect(mocks.fetch).toHaveBeenCalledTimes(callCount)
  })

  it('asks nothing while the page is hidden or after it closed', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    const background = create(createRun())

    background.start()
    await vi.advanceTimersByTimeAsync(10_000)
    visibility.mockRestore()

    expect(mocks.fetch).not.toHaveBeenCalled()

    background.dispose()
    await vi.advanceTimersByTimeAsync(10_000)

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('leaves a streaming reply alone', async () => {
    const background = create()

    isStreaming = true

    expect(await background.check()).toBe(true)
    expect(setMessages).not.toHaveBeenCalled()
  })

  it('asks nothing while the feature is off', async () => {
    isFeatureActive.value = false

    expect(await create().check()).toBe(false)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('keeps the last known state when a request fails', async () => {
    const background = create(createRun())

    mocks.fetch.mockRejectedValue(new Error('Offline'))

    expect(await background.check()).toBe(true)
  })

  it('shows a Stop at once and then the stored reply', async () => {
    const background = create(createRun())

    background.start()
    background.markStopped()

    expect(background.isActive.value).toBe(false)

    await vi.advanceTimersByTimeAsync(10_000)

    expect(setMessages).toHaveBeenCalledTimes(2)
    expect(background.isStopping.value).toBe(true)

    await vi.advanceTimersByTimeAsync(5_000)

    expect(setMessages).toHaveBeenCalledTimes(3)
    expect(background.isStopping.value).toBe(false)
    expect(mocks.fetch).not.toHaveBeenCalledWith(
      '/api/v1/chats/slug-1/background-run',
    )
  })
})
