import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { EffectScope } from 'vue'
import { useInfoMessage, useMessages } from '../../../app/composables/messages'
import {
  rememberReadChat,
  usePushPresence,
} from '../../../app/composables/push-presence'

const ENDPOINT = 'https://web.push.apple.com/phone'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
}))

const loggedIn = ref(true)
const isSubscribed = ref(true)
const visibility = ref<DocumentVisibilityState>('visible')

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useAuth', () => () => ({ loggedIn }))
mockNuxtImport('usePushNotifications', () => () => ({ isSubscribed }))
mockNuxtImport('useDocumentVisibility', () => () => visibility)

function openPath(path: string) {
  const { currentRoute } = useRouter()

  currentRoute.value = { ...currentRoute.value, path }
}

describe('usePushPresence', () => {
  let scope: EffectScope
  let getSubscription: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    loggedIn.value = true
    isSubscribed.value = true
    visibility.value = 'visible'
    openPath('/chats/open')
    useMessages().value = []
    useState('push-presence:read-chats').value = {}
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue({ notices: [] })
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

  describe('notices held back for this device', () => {
    const notice = { title: 'Your research is ready', url: '/chats/report' }

    function getLinks() {
      return useMessages().value.map(message => message.link?.to)
    }

    it('shows a message with a link to the chat', async () => {
      mocks.fetch.mockResolvedValue({ notices: [notice] })

      await start()

      expect(useMessages().value).toEqual([expect.objectContaining({
        type: 'info',
        title: 'Your research is ready',
        link: { to: '/chats/report', text: 'Open chat' },
      })])
    })

    it('shows nothing when the chat is already on screen', async () => {
      openPath('/chats/report')
      mocks.fetch.mockResolvedValue({ notices: [notice] })

      await start()

      expect(useMessages().value).toEqual([])
    })

    it('shows nothing about an answer the user read before leaving', async () => {
      openPath('/chats/report')
      await start()

      rememberReadChat('report')
      openPath('/chats/new')
      mocks.fetch.mockResolvedValueOnce({
        notices: [notice, { ...notice, url: '/chats/other' }],
      })
      await vi.advanceTimersByTimeAsync(15_000)

      expect(getLinks()).toEqual(['/chats/other'])
    })

    it('shows a message about an answer that came after the user left', async () => {
      openPath('/chats/report')
      await start()

      openPath('/chats/new')
      mocks.fetch.mockResolvedValueOnce({ notices: [notice] })
      await vi.advanceTimersByTimeAsync(15_000)

      expect(getLinks()).toEqual(['/chats/report'])
    })

    it('shows a later answer in a chat the user read before', async () => {
      await start()

      rememberReadChat('report')
      await vi.advanceTimersByTimeAsync(30_000)
      mocks.fetch.mockResolvedValueOnce({ notices: [notice] })
      await vi.advanceTimersByTimeAsync(15_000)

      expect(getLinks()).toEqual(['/chats/report'])
    })

    it('keeps one message for each chat, with its own id', async () => {
      mocks.fetch.mockResolvedValue({
        notices: [notice, { ...notice, url: '/chats/other' }, notice],
      })

      await start()

      expect(getLinks()).toEqual(['/chats/report', '/chats/other'])
      expect(new Set(useMessages().value.map(({ id }) => id)).size).toBe(2)
    })

    it('removes only the message of a chat that was opened', async () => {
      mocks.fetch.mockResolvedValueOnce({
        notices: [notice, { ...notice, url: '/chats/other' }],
      })

      await start()
      useInfoMessage('Saved')

      openPath('/chats/report')
      await vi.advanceTimersByTimeAsync(0)

      expect(getLinks()).toEqual([undefined, '/chats/other'])
    })
  })
})
