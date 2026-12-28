import type { SpaceKeyOwner } from '#shared/types/organization-keys.d'
import {
  providerMeta,
  resolveProviderMetaByKeyProviderId,
} from '#shared/utils/provider-meta'

interface KeyListResponse {
  keys: Array<{
    provider: string
    hasKey: boolean
    paidTierConfirmed?: boolean
    /** Only in the list of a space: who pays. */
    owner?: SpaceKeyOwner | null
    /** Only for the Gemini key of the site: which key this row is about. */
    version?: string | null
  }>
  /** Only in the list of an organization. */
  isMemberKeyAllowed?: boolean
  /** Only for the people who manage them. Null hides the switch. */
  isSiteKeyAllowed?: boolean | null
  areModelKeysOff?: boolean
}

interface KnownKeys extends KeyListResponse {
  listKey: string
}

export type UserKeyStatus = 'saved' | 'missing' | 'unknown'

export type KeyList = ReturnType<typeof useKeyList>

const PERSONAL_KEYS_PATH = '/api/v1/profiles/keys'
const PERSONAL_KEYS_KEY = 'user-keys'
const SPACE_KEYS_KEY_PREFIX = 'space-keys:'
/** The keys of every list this file and `key-place.ts` keep. */
const KEY_LIST_PATTERN = /^(user-keys$|site-keys$|space-keys:|organization-keys:)/

/**
 * The keys that work for the user in the space they are in: their own keys in
 * the personal space, and in an organization the organization's keys, plus
 * their own where the organization allows that. A page that manages the user's
 * own keys, or work that always runs on them, uses `usePersonalKeys` instead.
 */
export function useUserKeys() {
  const spaceId = useSpaceId()

  return useKeyList(
    () => spaceId.value ? '/api/v1/spaces/keys' : PERSONAL_KEYS_PATH,
    () => spaceId.value ? `${SPACE_KEYS_KEY_PREFIX}${spaceId.value}` : PERSONAL_KEYS_KEY,
  )
}

/**
 * After an organization turned a provider on or off, which changes the keys
 * that work in its chats (BES-848).
 */
export async function refreshSpaceKeys(): Promise<void> {
  const listKeys = Object.keys(useNuxtApp().payload.data).filter((key) => {
    return key.startsWith(SPACE_KEYS_KEY_PREFIX)
  })

  clearNuxtData(listKeys)
  await refreshNuxtData(listKeys)
}

/** The user's own keys, whatever space they are in. */
export function usePersonalKeys() {
  return useKeyList(() => PERSONAL_KEYS_PATH, () => PERSONAL_KEYS_KEY)
}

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
 * Lookups read `knownRows` rather than the raw fetch `data`, so a
 * transient failure (rate limit, offline) on a background refresh keeps
 * reporting the previously fetched rows instead of blanking every provider
 * back to the loading/fail-open state.
 */
export function useKeyList(
  getPath: () => `/api/${string}`,
  getListKey: () => string,
) {
  const nuxtApp = useNuxtApp()
  const listKey = computed<string>(getListKey)
  const {
    data,
    pending: isFetching,
    error,
    refresh: refreshList,
  } = useLazyFetch<KeyListResponse>(getPath, {
    key: listKey,
    server: false,
    dedupe: 'defer',
    getCachedData(key, app, context) {
      if (
        context.cause === 'refresh:manual'
        || context.cause === 'refresh:hook'
      ) {
        return
      }

      return app.static.data[key] ?? app.payload.data[key]
    },
  })

  const lastKnownKeys = shallowRef<KnownKeys | null>(null)

  watch(data, (value) => {
    if (value) {
      lastKnownKeys.value = { ...value, listKey: listKey.value }
    }
  }, { immediate: true })

  /** The rows of another space never count, not even for a moment. */
  const known = computed<KeyListResponse | null>(() => {
    return lastKnownKeys.value?.listKey === listKey.value
      ? lastKnownKeys.value
      : null
  })

  const knownRows = computed<KeyListResponse['keys'] | null>(() => {
    return known.value?.keys ?? null
  })

  const pending = computed<boolean>(() => {
    return isFetching.value && !knownRows.value
  })

  /**
   * Takes the `keys.provider` enum value, which is NOT interchangeable with a
   * gateway's `GatewayId` — `vercel` is stored as `vercel-gateway`. Resolve
   * gateway and provider ids through `hasKeyForProvider` instead of building
   * that string at a call site.
   */
  function hasKey(keyProviderId: string): boolean {
    const entry = knownRows.value?.find((row) => {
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
    if (!knownRows.value && (pending.value || error.value)) {
      return 'unknown'
    }

    const keyProviderId = providerMeta[providerOrGatewayId]?.keyProviderId

    if (!keyProviderId) {
      return 'unknown'
    }

    const entry = knownRows.value?.find((row) => {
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
    const rows = knownRows.value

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
    const rows = knownRows.value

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
   * A key that can answer a message, unlike a search key alone. Fails open,
   * as `hasAnyKey` does.
   */
  const hasModelKey = computed<boolean>(() => {
    return knownRows.value?.some((row) => {
      const kind = resolveProviderMetaByKeyProviderId(row.provider)?.kind

      return row.hasKey && (kind === 'provider' || kind === 'gateway')
    }) ?? true
  })

  /**
   * Whether the user confirmed that their Gemini key is on a paid Google
   * Cloud project. Fails closed, unlike `hasKey`: an unknown answer means
   * not confirmed, so the picker never offers Gemini in a chat that holds
   * Google data on a guess.
   */
  const isGeminiPaidTierConfirmed = computed<boolean>(() => {
    const entry = knownRows.value?.find((row) => {
      return row.provider === 'google'
    })

    return entry?.paidTierConfirmed === true
  })

  const geminiKeyVersion = computed<string | null>(() => {
    return knownRows.value?.find((row) => {
      return row.provider === 'google'
    })?.version ?? null
  })

  /** Null in the personal space, without a key and until the rows load. */
  function getSpaceKeyOwner(keyProviderId: string): SpaceKeyOwner | null {
    return knownRows.value?.find((row) => {
      return row.provider === keyProviderId
    })?.owner ?? null
  }

  /** Fails closed: a key that is not known yet is not the organization's. */
  function isPaidByOrganization(keyProviderId: string): boolean {
    return getSpaceKeyOwner(keyProviderId) === 'organization'
  }

  /** The organization lets its members use their own keys there. */
  const isMemberKeyAllowed = computed<boolean>(() => {
    return known.value?.isMemberKeyAllowed === true
  })

  /** The organization lets its chats run on the keys of the site. */
  const isSiteKeyAllowed = computed<boolean | null>(() => {
    return known.value?.isSiteKeyAllowed ?? null
  })

  /**
   * The organization has keys for a model, but turned the provider of each one
   * off. Another key does not help then. Fails closed.
   */
  const areModelKeysOff = computed<boolean>(() => {
    return known.value?.areModelKeysOff === true
  })

  /**
   * One saved key can change several lists: the user's own key also counts in
   * an organization that allows it, and the list of an organization's key page
   * is not the list of its chats. The other lists are forgotten, so the next
   * page that needs one asks the server.
   */
  async function refresh() {
    const otherListKeys = Object.keys(nuxtApp.payload.data).filter((key) => {
      return KEY_LIST_PATTERN.test(key) && key !== listKey.value
    })

    clearNuxtData(otherListKeys)

    await Promise.all([refreshList(), refreshNuxtData(otherListKeys)])
  }

  return {
    pending,
    error,
    hasKey,
    hasKeyForProvider,
    keyStatusForProvider,
    getSpaceKeyOwner,
    isPaidByOrganization,
    isMemberKeyAllowed,
    isSiteKeyAllowed,
    areModelKeysOff,
    hasAnyKey,
    hasModelKey,
    savedKeyProviderIds,
    isGeminiPaidTierConfirmed,
    geminiKeyVersion,
    refresh,
  }
}
