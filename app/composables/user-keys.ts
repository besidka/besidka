import {
  providerMeta,
  resolveProviderMetaByKeyProviderId,
} from '#shared/utils/provider-meta'

interface UserKeysResponse {
  keys: Array<{
    provider: string
    hasKey: boolean
    paidTierConfirmed?: boolean
  }>
}

export type UserKeyStatus = 'saved' | 'missing' | 'unknown'

/**
 * Key presence for every provider and gateway, fetched once into shared state.
 * Several independent components call this on every chat page mount, so the
 * fetch is deduped two ways: `dedupe: 'defer'` makes concurrent first-mount
 * callers share one in-flight request instead of each canceling and
 * restarting it, and `getCachedData` makes a later mount (a chat-to-chat
 * navigation) reuse the already-fetched rows instead of refetching at all.
 *
 * `server: false` is deliberate, not an SSR optimization left off by
 * accident: every consumer of this summary (`ModelsTrigger.vue`'s picker,
 * `ChatInput.client.vue`'s `useChatInput()`) already renders behind
 * `<ClientOnly>` or lives in a `.client.vue`, so an SSR-side fetch is never
 * reflected in the shipped HTML — it only ever fed the client's cache. Doing
 * that fetch on the server also makes `nuxtApp.payload.data['user-keys']`
 * "sticky" for the whole SPA session (`getCachedData` below returns it
 * unconditionally), which permanently pins the summary to whatever the
 * server saw on the very first request, bypassing any later, real,
 * client-observable fetch. Keeping the fetch client-only means the value
 * `getCachedData` caches was always produced by an actual browser request.
 *
 * Every lookup fails OPEN — an id the summary does not mention, a request still
 * in flight, and a request that failed all report "has a key". Gating is UI
 * guidance layered on top of the server's 401, so the worst case of failing
 * open is the pre-existing behavior, while failing closed would disable a
 * working account's entire model list on a slow or broken response.
 *
 * Lookups read `lastKnownKeys` rather than the raw fetch `data`, so a
 * transient failure (rate limit, offline) on a background refresh keeps
 * reporting the previously fetched rows instead of blanking every provider
 * back to the loading/fail-open state.
 */
export function useUserKeys() {
  const {
    data,
    pending: isFetching,
    error,
    refresh,
  } = useLazyFetch<UserKeysResponse>('/api/v1/profiles/keys', {
    key: 'user-keys',
    server: false,
    dedupe: 'defer',
    getCachedData(key, nuxtApp, context) {
      if (
        context.cause === 'refresh:manual'
        || context.cause === 'refresh:hook'
      ) {
        return
      }

      return nuxtApp.static.data[key] ?? nuxtApp.payload.data[key]
    },
  })

  const lastKnownKeys = shallowRef<UserKeysResponse | null>(null)

  watch(data, (value) => {
    if (value) {
      lastKnownKeys.value = value
    }
  }, { immediate: true })

  const pending = computed<boolean>(() => {
    return isFetching.value && !lastKnownKeys.value
  })

  /**
   * Takes the `keys.provider` enum value, which is NOT interchangeable with a
   * gateway's `GatewayId` — `vercel` is stored as `vercel-gateway`. Resolve
   * gateway and provider ids through `hasKeyForProvider` instead of building
   * that string at a call site.
   */
  function hasKey(keyProviderId: string): boolean {
    const entry = lastKnownKeys.value?.keys.find((row) => {
      return row.provider === keyProviderId
    })

    if (!entry) {
      return true
    }

    return entry.hasKey
  }

  function hasKeyForProvider(providerOrGatewayId: string): boolean {
    const keyProviderId = providerMeta[providerOrGatewayId]?.keyProviderId

    if (!keyProviderId) {
      return true
    }

    return hasKey(keyProviderId)
  }

  /**
   * The keys page's counterpart to `hasKeyForProvider`, and deliberately NOT
   * fail-open: a still-loading, failed, or unrecognized lookup reports
   * `'unknown'` so the UI can stay silent instead of badging a keyless
   * provider as saved. Picker gating wants the opposite trade-off — never
   * swap one for the other.
   *
   * Gated on `pending` rather than the raw in-flight flag for the same reason
   * that computed exists: the post-save/post-delete `refresh()` must resolve
   * against the rows already held, or every card's badge, delete button and
   * placeholder would blank out and pop back on each save. Once rows have
   * been fetched at least once, a later `pending`/`error` state no longer
   * forces `'unknown'` — the known rows keep reporting instead.
   */
  function keyStatusForProvider(providerOrGatewayId: string): UserKeyStatus {
    if (!lastKnownKeys.value && (pending.value || error.value)) {
      return 'unknown'
    }

    const keyProviderId = providerMeta[providerOrGatewayId]?.keyProviderId

    if (!keyProviderId) {
      return 'unknown'
    }

    const entry = lastKnownKeys.value?.keys.find((row) => {
      return row.provider === keyProviderId
    })

    if (!entry) {
      return 'unknown'
    }

    return entry.hasKey ? 'saved' : 'missing'
  }

  /**
   * Key provider ids with a saved key, or null until the summary loads. Not
   * fail-open, unlike `hasKey`: callers that act on it must wait for rows.
   */
  const savedKeyProviderIds = computed<string[] | null>(() => {
    const rows = lastKnownKeys.value?.keys

    if (!rows) {
      return null
    }

    return rows
      .filter((row) => {
        return row.hasKey
      })
      .map((row) => {
        return row.provider
      })
  })

  const hasAnyKey = computed<boolean>(() => {
    const rows = lastKnownKeys.value?.keys

    if (!rows) {
      return true
    }

    return rows.some((row) => {
      return row.hasKey
        && resolveProviderMetaByKeyProviderId(row.provider)?.kind
        !== 'memory-check'
    })
  })

  /**
   * Whether the user confirmed that their Gemini key is on a paid Google
   * Cloud project. Fails closed, unlike `hasKey`: an unknown answer means
   * not confirmed, so the picker never offers Gemini in a chat that holds
   * Google data on a guess.
   */
  const isGeminiPaidTierConfirmed = computed<boolean>(() => {
    const entry = lastKnownKeys.value?.keys.find((row) => {
      return row.provider === 'google'
    })

    return entry?.paidTierConfirmed === true
  })

  return {
    pending,
    error,
    hasKey,
    hasKeyForProvider,
    keyStatusForProvider,
    hasAnyKey,
    savedKeyProviderIds,
    isGeminiPaidTierConfirmed,
    refresh,
  }
}
