import { PUSH_PRESENCE_INTERVAL_MS } from '#shared/utils/push-presence'

/**
 * Tells the server, while this page is on screen, that its device does not
 * need a "response ready" push. Only the server can hold a push back: once it
 * is delivered, the service worker has to show it, or WebKit revokes the
 * subscription (see docs/push-notifications.md, "Devices in use"). There is no
 * "left" report, because a suspended or closed page may never send it. The
 * server waits for the next report instead and sends the push without one.
 */
export function usePushPresence(): void {
  const { loggedIn } = useAuth()
  const { isSubscribed } = usePushNotifications()
  const visibility = useDocumentVisibility()

  const isOnScreen = computed<boolean>(() => {
    return loggedIn.value
      && isSubscribed.value
      && visibility.value === 'visible'
  })

  async function reportPresence(): Promise<void> {
    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()

      if (!subscription || !isOnScreen.value) {
        return
      }

      await $fetch('/api/v1/push/presence', {
        method: 'POST',
        body: { endpoint: subscription.endpoint },
      })
    } catch (exception) {
      void exception
    }
  }

  const { pause, resume } = useIntervalFn(
    reportPresence,
    PUSH_PRESENCE_INTERVAL_MS,
    { immediate: false, immediateCallback: true },
  )

  watch(isOnScreen, (isActive) => {
    if (isActive) {
      resume()
    } else {
      pause()
    }
  }, { immediate: true })
}
