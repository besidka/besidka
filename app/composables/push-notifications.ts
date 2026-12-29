import { parseError } from 'evlog'

// Long-standing, universally-compatible conversion — every browser that
// implements the Push API accepts a BufferSource applicationServerKey; only
// newer ones also accept a raw base64url string, so converting here rather
// than passing the string directly maximizes compatibility on older iOS
// Safari, the priority target for this feature.
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - base64String.length % 4) % 4)
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const rawData = globalThis.atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let index = 0; index < rawData.length; index += 1) {
    outputArray[index] = rawData.charCodeAt(index)
  }

  return outputArray
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) {
    return ''
  }

  const bytes = new Uint8Array(buffer)
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return globalThis.btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

const PUSH_ENDPOINT_STORAGE_KEY = 'besidka:push-endpoint'
const STATE_KNOWN_FALLBACK_MS = 5000

function readStoredEndpoint(): string | null {
  try {
    return globalThis.localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY)
  } catch (exception) {
    void exception

    return null
  }
}

function writeStoredEndpoint(endpoint: string): void {
  try {
    globalThis.localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, endpoint)
  } catch (exception) {
    void exception
  }
}

function clearStoredEndpoint(): void {
  try {
    globalThis.localStorage.removeItem(PUSH_ENDPOINT_STORAGE_KEY)
  } catch (exception) {
    void exception
  }
}

async function uploadSubscription(
  subscription: Pick<PushSubscription, 'endpoint' | 'getKey'>,
): Promise<void> {
  const storedEndpoint = readStoredEndpoint()
  const previousEndpoint = storedEndpoint
    && storedEndpoint !== subscription.endpoint
    ? storedEndpoint
    : undefined

  await $fetch('/api/v1/push/subscribe', {
    method: 'POST',
    body: {
      endpoint: subscription.endpoint,
      keys: {
        p256dh: arrayBufferToBase64Url(subscription.getKey('p256dh')),
        auth: arrayBufferToBase64Url(subscription.getKey('auth')),
      },
      ...(previousEndpoint ? { previousEndpoint } : {}),
    },
  })

  writeStoredEndpoint(subscription.endpoint)
}

// After a VAPID key rotation, a browser's existing PushManager subscription
// stays bound to the applicationServerKey it was created with, so it must be
// unsubscribed and recreated with the current key before it can be used again.
function isApplicationServerKeyStale(
  applicationServerKey: ArrayBuffer | null | undefined,
  vapidPublicKey: string,
): boolean {
  if (!applicationServerKey) {
    return false
  }

  const configuredKey = urlBase64ToUint8Array(vapidPublicKey)
  const currentKey = new Uint8Array(applicationServerKey)

  if (configuredKey.length !== currentKey.length) {
    return true
  }

  return configuredKey.some((byte, index) => byte !== currentKey[index])
}

const BRAVE_PRIVACY_SETTINGS = 'brave://settings/privacy'

export interface PushFailure {
  title: string
  description?: string
  /** A page may not open such an address, so the user gets it to copy. */
  settingsAddress?: string
}

/**
 * `pushManager.subscribe()` rejects with an AbortError when the browser cannot
 * register with its own push service (FCM in Chromium). Its message,
 * "Registration failed - push service error", does not tell the user what to
 * do. A failed upload to our API is a FetchError, never an AbortError.
 */
function isPushServiceError(exception: unknown): boolean {
  return exception instanceof DOMException && exception.name === 'AbortError'
}

async function isBraveBrowser(): Promise<boolean> {
  const { brave } = navigator as Navigator & {
    brave?: { isBrave?: () => Promise<boolean> }
  }

  try {
    return await brave?.isBrave?.() === true
  } catch (exception) {
    void exception

    return false
  }
}

async function describeSubscribeFailure(
  exception: unknown,
): Promise<PushFailure> {
  if (!isPushServiceError(exception)) {
    const parsedException = parseError(exception)

    return {
      title: parsedException.message || 'Failed to enable push notifications',
      description: parsedException.why,
    }
  }

  if (await isBraveBrowser()) {
    return {
      title: 'Brave may be blocking push notifications',
      description: `Open ${BRAVE_PRIVACY_SETTINGS} in a new tab, turn on "Use `
        + 'Google services for push messaging" and restart Brave. Already on? '
        + 'Check your VPN or firewall.',
      settingsAddress: BRAVE_PRIVACY_SETTINGS,
    }
  }

  return {
    title: 'Your browser couldn\'t reach its push service',
    description: 'A VPN, a firewall, an ad blocker or a privacy setting of '
      + 'the browser may block it. Check them, restart the browser and try '
      + 'again.',
  }
}

function showSubscribeFailure(failure: PushFailure): void {
  if (!failure.settingsAddress) {
    useErrorMessage(failure.title, failure.description)

    return
  }

  useErrorMessage(failure.title, failure.description, undefined, {
    value: failure.settingsAddress,
    text: 'Copy settings address',
  })
}

export function usePushNotifications() {
  const { public: { vapidPublicKey } } = useRuntimeConfig()
  const { loggedIn } = useAuth()
  const permission = useState<NotificationPermission>(
    'push-notifications:permission',
    () => 'default',
  )
  const isSubscribed = useState<boolean>(
    'push-notifications:is-subscribed',
    () => false,
  )
  const hasAutoRefreshed = useState<boolean>(
    'push-notifications:has-auto-refreshed',
    () => false,
  )

  const isStateKnown = useState<boolean>(
    'push-notifications:is-state-known',
    () => false,
  )

  const pushServiceFailure = useState<PushFailure | null>(
    'push-notifications:push-service-failure',
    () => null,
  )

  const isSupported = computed<boolean>(() => {
    if (!import.meta.client) {
      return false
    }

    return 'serviceWorker' in navigator
      && 'PushManager' in window
      && 'Notification' in window
      && Boolean(vapidPublicKey)
  })

  async function refreshState(): Promise<void> {
    const stateKnownFallback = setTimeout(() => {
      isStateKnown.value = true
    }, STATE_KNOWN_FALLBACK_MS)

    try {
      await readCurrentState()
    } finally {
      clearTimeout(stateKnownFallback)
      isStateKnown.value = true
    }
  }

  async function readCurrentState(): Promise<void> {
    if (!isSupported.value) {
      return
    }

    permission.value = Notification.permission

    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()
      const isStale = subscription !== null
        && isApplicationServerKeyStale(
          subscription.options?.applicationServerKey,
          vapidPublicKey,
        )

      if (isStale && Notification.permission === 'granted'
        && loggedIn.value) {
        try {
          await subscription.unsubscribe()

          const freshSubscription
            = await registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(
                vapidPublicKey,
              ) as BufferSource,
            })

          await uploadSubscription(freshSubscription)

          isSubscribed.value = true

          return
        } catch (exception) {
          void exception
        }
      }

      isSubscribed.value = subscription !== null
      isStateKnown.value = true

      if (subscription !== null && loggedIn.value) {
        try {
          await uploadSubscription(subscription)
        } catch (exception) {
          const parsedException = parseError(exception)

          useErrorMessage(
            parsedException.message
            || 'Failed to refresh push notification subscription',
            parsedException.why,
          )
        }
      }
    } catch (exception) {
      void exception
    }
  }

  // Must be called directly from a user-gesture handler (a click) — Safari
  // and Firefox refuse to show the native permission dialog otherwise, and
  // this is also the project's compliance-required moment to have already
  // shown contextual disclosure before this runs (see the calling banner
  // component, not this composable).
  // `silent` is for an attempt the user did not start: it shows no message.
  async function subscribe(
    options: { silent?: boolean } = {},
  ): Promise<boolean> {
    if (!isSupported.value) {
      return false
    }

    pushServiceFailure.value = null

    const result = await Notification.requestPermission()

    permission.value = result

    if (result !== 'granted') {
      return false
    }

    try {
      const registration = await navigator.serviceWorker.ready
      const existingSubscription
        = await registration.pushManager.getSubscription()
      const isStale = existingSubscription !== null
        && isApplicationServerKeyStale(
          existingSubscription.options?.applicationServerKey,
          vapidPublicKey,
        )

      if (isStale) {
        await existingSubscription.unsubscribe()
      }

      const subscription = (existingSubscription && !isStale)
        ? existingSubscription
        : await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            vapidPublicKey,
          ) as BufferSource,
        })

      await uploadSubscription(subscription)

      isSubscribed.value = true

      return true
    } catch (exception) {
      const failure = await describeSubscribeFailure(exception)

      if (isPushServiceError(exception)) {
        pushServiceFailure.value = failure
      }

      if (!options.silent) {
        showSubscribeFailure(failure)
      }

      return false
    }
  }

  async function unsubscribe(): Promise<void> {
    if (!isSupported.value) {
      return
    }

    try {
      const registration = await navigator.serviceWorker.ready
      const subscription = await registration.pushManager.getSubscription()

      if (!subscription) {
        isSubscribed.value = false

        return
      }

      const endpoint = subscription.endpoint

      await subscription.unsubscribe()

      // Unlike subscribe()/refreshState(), a failed POST here is left
      // silent on purpose: the browser-side unsubscribe above already
      // succeeded, so isSubscribed correctly reflects this device's real
      // state regardless. The stale server row self-heals on its own next
      // send attempt (sendToSubscription in server/utils/push.ts deletes it
      // on the push service's 404/410), so there's nothing actionable to
      // surface to the user.
      await $fetch('/api/v1/push/unsubscribe', {
        method: 'POST',
        body: { endpoint },
      })
    } catch (exception) {
      void exception
    } finally {
      clearStoredEndpoint()
      isSubscribed.value = false
    }
  }

  async function watchPermissionChanges(): Promise<void> {
    if (!('permissions' in navigator)) {
      return
    }

    try {
      const permissionStatus = await navigator.permissions.query({
        name: 'notifications' as PermissionName,
      })

      permissionStatus.onchange = () => {
        permission.value = Notification.permission
      }
    } catch (exception) {
      void exception
    }
  }

  if (import.meta.client && !hasAutoRefreshed.value) {
    hasAutoRefreshed.value = true
    refreshState().then(watchPermissionChanges).catch((exception) => {
      void exception
    })
  }

  return {
    isSupported,
    isStateKnown,
    permission,
    isSubscribed,
    pushServiceFailure,
    refreshState,
    subscribe,
    unsubscribe,
  }
}
