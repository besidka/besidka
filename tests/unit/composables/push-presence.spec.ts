import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { EffectScope } from 'vue'
import { usePushPresence } from '../../../app/composables/push-presence'

const ENDPOINT = 'https://web.push.apple.com/phone'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(async () => undefined),
}))

const loggedIn = ref(true)
const isSubscribed = ref(true)
const visibility = ref<DocumentVisibilityState>('visible')

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useAuth', () => () => ({ loggedIn }))
mockNuxtImport('usePushNotifications', () => () => ({ isSubscribed }))
mockNuxtImport('useDocumentVisibility', () => () => visibility)

describe('usePushPresence', () => {
  let scope: EffectScope
  let getSubscription: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    loggedIn.value = true
    isSubscribed.value = true
    visibility.value = 'visible'
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue(undefined)
    getSubscription = vi.fn(async () => ({ endpoint: ENDPOINT }))
    vi.stubGlobal('navigator', {
      serviceWorker: {
        ready: Promise.resolve({ pushManager: { getSubscription } }),
      },
    })
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function start() {
    scope.run(() => usePushPresence())
    await vi.advanceTimersByTimeAsync(0)
  }

  it('reports at once and then every 15 seconds', async () => {
    await start()

    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/push/presence',
      { method: 'POST', body: { endpoint: ENDPOINT } },
    )

    await vi.advanceTimersByTimeAsync(30_000)

    expect(mocks.fetch).toHaveBeenCalledTimes(3)
  })

  it('stops while hidden and reports at once when shown again', async () => {
    await start()

    visibility.value = 'hidden'
    await vi.advanceTimersByTimeAsync(60_000)

    expect(mocks.fetch).toHaveBeenCalledTimes(1)

    visibility.value = 'visible'
    await vi.advanceTimersByTimeAsync(0)

    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })

  it('does not report a page hidden while it read the subscription', async () => {
    getSubscription.mockImplementation(async () => {
      visibility.value = 'hidden'

      return { endpoint: ENDPOINT }
    })

    await start()

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['signed out', loggedIn],
    ['not subscribed', isSubscribed],
  ])('stays silent when %s', async (_label, state) => {
    state.value = false

    await start()
    await vi.advanceTimersByTimeAsync(60_000)

    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('keeps reporting after a failed request', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('offline'))

    await start()
    await vi.advanceTimersByTimeAsync(15_000)

    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })
})
