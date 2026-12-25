import {
  PUSH_PRESENCE_GRACE_MS,
  PUSH_PRESENCE_INTERVAL_MS,
} from '#shared/utils/push-presence'

const READ_CHAT_MEMORY_MS = PUSH_PRESENCE_INTERVAL_MS
  + 2 * PUSH_PRESENCE_GRACE_MS

const useReadChats = () => {
  return useState<Record<string, number>>('push-presence:read-chats', () => {
    return {}
  })
}

/**
 * Called when the user leaves a chat with no answer on its way, so everything
 * in it was on screen. The notice about the last answer can still be waiting
 * on the server then, for up to one presence report.
 */
export function rememberReadChat(slug: string): void {
  useReadChats().value[`/chats/${slug}`] = Date.now()
}

/**
 * Tells the server, while this page is on screen, that its device does not
 * need a "response ready" push. Only the server can hold a push back: once it
 * is delivered, the service worker has to show it, or WebKit revokes the
 * subscription (see docs/push-notifications.md, "Devices in use"). There is no
 * "left" report, because a suspended or closed page may never send it. The
 * server waits for the next report instead and sends the push without one.
 *
 * The answer brings the notices the server held back for this device. They
 * become in-app messages, unless the user has the chat on screen or read it
 * there just before leaving it.
 */
export function usePushPresence(): void {
  const { loggedIn } = useAuth()
  const { isSubscribed } = usePushNotifications()
  const visibility = useDocumentVisibility()
  const messages = useMessages()
  const readChats = useReadChats()
  const currentRoute = useRouter().currentRoute

  const isOnScreen = computed<boolean>(() => {
    return loggedIn.value
      && isSubscribed.value
      && visibility.value === 'visible'
  })

  function removeMessagesAbout(path: string): void {
    messages.value = messages.value.filter((message) => {
      return message.link?.to !== path
    })
  }

  function showNotice(notice: { title: string, url: string }): void {
    const readAt = readChats.value[notice.url] ?? 0
    const isRead = Date.now() - readAt < READ_CHAT_MEMORY_MS

    if (isRead || notice.url === currentRoute.value.path) {
      return
    }

    removeMessagesAbout(notice.url)
    useInfoMessage(notice.title, undefined, {
      to: notice.url,
      text: 'Open chat',
    })
  }

  async function reportPresence(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()

      if (!subscription || !isOnScreen.value) {
        return
      }

      const { notices } = await $fetch('/api/v1/push/presence', {
        method: 'POST',
        body: { endpoint: subscription.endpoint },
      })

      notices.forEach(showNotice)
    } catch (exception) {
      void exception
    }
  }

  const { pause, resume } = useIntervalFn(
    reportPresence,
    PUSH_PRESENCE_INTERVAL_MS,
    { immediate: false, immediateCallback: true },
  )

  watch(() => currentRoute.value.path, removeMessagesAbout)

  watch(isOnScreen, (isActive) => {
    if (isActive) {
      resume()
    } else {
      pause()
    }
  }, { immediate: true })
}
