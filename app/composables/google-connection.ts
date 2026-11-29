import type { NuxtApp } from '#app'
import type { GoogleConnectionStatusResponse } from '#shared/utils/google-connections'

export const GOOGLE_CONNECTION_FETCH_KEY = 'google-drive-connection'
export const GOOGLE_CONNECTION_SIGNATURE_STATE_KEY
  = 'google-connection:feature-signature'

interface GoogleFeatureSignatures {
  recorded: string | null
  current: string
}

export function readCachedConnection(
  key: string,
  nuxtApp: NuxtApp,
  context: { cause: string },
): GoogleConnectionStatusResponse | undefined {
  if (context.cause === 'refresh:manual') {
    return undefined
  }

  return nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
}

export function buildGoogleFeatureSignature(
  activeStates: readonly boolean[],
): string {
  return activeStates.map((isActive) => {
    return isActive ? '1' : '0'
  }).join('')
}

export function readCachedConnectionForFeatures(
  key: string,
  nuxtApp: NuxtApp,
  context: { cause: string },
  signatures: GoogleFeatureSignatures,
): GoogleConnectionStatusResponse | undefined {
  if (signatures.recorded !== signatures.current) {
    return undefined
  }

  return readCachedConnection(key, nuxtApp, context)
}

/**
 * The Google Drive connection status of the API Keys page. Fetched once
 * per session and reused when the page is opened again; `refresh()` after
 * a connect or disconnect fetches it anew. The status route needs only a
 * session, so a connected user sees the connection even while the
 * `google.drive` flag is off. What the status carries (the own client part)
 * depends on the `google.*` flags, so the cached status is dropped when any
 * of them changed since it was fetched.
 */
export function useGoogleConnection() {
  const driveFeature = useFeature('google.drive')
  const ownClientFeature = useFeature('google.byo')
  const gmailFeature = useFeature('google.gmail')
  const calendarFeature = useFeature('google.calendar')
  const fetchedSignature = useState<string | null>(
    GOOGLE_CONNECTION_SIGNATURE_STATE_KEY,
    () => null,
  )

  function readCurrentSignature(): string {
    return buildGoogleFeatureSignature([
      driveFeature.value.active,
      ownClientFeature.value.active,
      gmailFeature.value.active,
      calendarFeature.value.active,
    ])
  }

  return useLazyFetch('/api/v1/google/connections', {
    key: GOOGLE_CONNECTION_FETCH_KEY,
    getCachedData: (key, nuxtApp, context) => {
      return readCachedConnectionForFeatures(key, nuxtApp, context, {
        recorded: fetchedSignature.value,
        current: readCurrentSignature(),
      })
    },
    onRequest: () => {
      fetchedSignature.value = readCurrentSignature()
    },
  })
}
