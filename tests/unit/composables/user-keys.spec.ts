import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef, toValue } from 'vue'
import {
  usePersonalKeys,
  useUserKeys,
} from '../../../app/composables/user-keys'

interface KeySummaryRow {
  provider: string
  hasKey: boolean
  owner?: 'organization' | 'you' | null
}

const mocks = vi.hoisted(() => ({
  useLazyFetch: vi.fn(),
  refresh: vi.fn(),
}))

const spaceId = ref<string | null>(null)

mockNuxtImport('useLazyFetch', () => mocks.useLazyFetch)
mockNuxtImport('useSpaceId', () => () => spaceId)

function createFetchState(
  rows: KeySummaryRow[] | null,
  options: { pending?: boolean, error?: unknown } = {},
) {
  return {
    data: shallowRef(rows ? { keys: rows } : null),
    pending: shallowRef(options.pending ?? false),
    error: shallowRef(options.error ?? null),
    refresh: mocks.refresh,
  }
}

function useSummary(
  rows: KeySummaryRow[] | null,
  options: { pending?: boolean, error?: unknown } = {},
) {
  const state = createFetchState(rows, options)

  mocks.useLazyFetch.mockReturnValue(state)

  return state
}

describe('useUserKeys', () => {
  beforeEach(() => {
    mocks.useLazyFetch.mockReset()
    mocks.refresh.mockReset()
    spaceId.value = null
  })

  it('shares a single keyed request across every caller', () => {
    useSummary([])

    useUserKeys()
    useUserKeys()

    const requestedKeys = mocks.useLazyFetch.mock.calls.map((call) => {
      return [toValue(call[0]), toValue(call[1]?.key)]
    })

    expect(requestedKeys).toEqual([
      ['/api/v1/profiles/keys', 'user-keys'],
      ['/api/v1/profiles/keys', 'user-keys'],
    ])
  })

  it('caches the summary across navigation instead of refetching', () => {
    useSummary([])

    useUserKeys()

    const options = mocks.useLazyFetch.mock.calls[0]?.[1]

    expect(typeof options.getCachedData).toBe('function')
    expect(options.getCachedData('user-keys', {
      static: { data: {} },
      payload: { data: { 'user-keys': { keys: [] } } },
    }, { cause: 'initial' })).toEqual({ keys: [] })
  })

  it('does not serve a cached summary for a manual refresh', () => {
    useSummary([])

    useUserKeys()

    const options = mocks.useLazyFetch.mock.calls[0]?.[1]

    expect(options.getCachedData('user-keys', {
      static: { data: {} },
      payload: { data: { 'user-keys': { keys: [] } } },
    }, { cause: 'refresh:manual' })).toBeUndefined()
  })

  it('reports presence per provider from the summary', () => {
    useSummary([
      { provider: 'google', hasKey: true },
      { provider: 'openai', hasKey: false },
    ])

    const { hasKey } = useUserKeys()

    expect(hasKey('google')).toBe(true)
    expect(hasKey('openai')).toBe(false)
  })

  it('resolves a gateway through its keys-table id, not its bare GatewayId', () => {
    useSummary([
      { provider: 'vercel-gateway', hasKey: false },
      { provider: 'openrouter', hasKey: true },
    ])

    const { hasKeyForProvider } = useUserKeys()

    expect(hasKeyForProvider('vercel')).toBe(false)
    expect(hasKeyForProvider('openrouter')).toBe(true)
  })

  it('resolves cloudflare through its keys-table id, cloudflare-gateway', () => {
    useSummary([
      { provider: 'cloudflare-gateway', hasKey: false },
    ])

    const { hasKey, hasKeyForProvider } = useUserKeys()

    expect(hasKeyForProvider('cloudflare')).toBe(false)
    expect(hasKey('cloudflare')).toBe(true)

    useSummary([
      { provider: 'cloudflare-gateway', hasKey: true },
    ])

    expect(useUserKeys().hasKeyForProvider('cloudflare')).toBe(true)
  })

  it('fails open on the bare GatewayId, which is why the mapping is required', () => {
    useSummary([{ provider: 'vercel-gateway', hasKey: false }])

    const { hasKey } = useUserKeys()

    expect(hasKey('vercel-gateway')).toBe(false)
    expect(hasKey('vercel')).toBe(true)
  })

  it('maps a direct provider onto its identically named key id', () => {
    useSummary([{ provider: 'moonshotai', hasKey: false }])

    const { hasKeyForProvider } = useUserKeys()

    expect(hasKeyForProvider('moonshotai')).toBe(false)
  })

  it('reports every provider as available while the first fetch is in flight', () => {
    useSummary(null, { pending: true })

    const { pending, hasKey, hasKeyForProvider, hasAnyKey } = useUserKeys()

    expect(pending.value).toBe(true)
    expect(hasKey('google')).toBe(true)
    expect(hasKeyForProvider('vercel')).toBe(true)
    expect(hasAnyKey.value).toBe(true)
  })

  it('reports every provider as available when the summary request failed', () => {
    useSummary(null, { error: new Error('offline') })

    const { hasKey, hasKeyForProvider, hasAnyKey } = useUserKeys()

    expect(hasKey('google')).toBe(true)
    expect(hasKeyForProvider('openai')).toBe(true)
    expect(hasAnyKey.value).toBe(true)
  })

  it('stops reporting pending once data is loaded, so a refresh cannot re-open the gate', () => {
    const state = useSummary([{ provider: 'google', hasKey: false }])

    state.pending.value = true

    const { pending, hasKey } = useUserKeys()

    expect(pending.value).toBe(false)
    expect(hasKey('google')).toBe(false)
  })

  it('does not count a TypeSafe AI memory-check key as a chat key', () => {
    useSummary([
      { provider: 'google', hasKey: false },
      { provider: 'typesafe', hasKey: true },
    ])

    const { hasAnyKey, keyStatusForProvider } = useUserKeys()

    expect(hasAnyKey.value).toBe(false)
    expect(keyStatusForProvider('typesafe')).toBe('saved')
  })

  it('fails open for an id the summary does not mention', () => {
    useSummary([{ provider: 'google', hasKey: false }])

    const { hasKey, hasKeyForProvider } = useUserKeys()

    expect(hasKey('unknown-provider-id')).toBe(true)
    expect(hasKey('cloudflare-gateway')).toBe(true)
    expect(hasKeyForProvider('not-a-provider')).toBe(true)
  })

  it('reflects a newly saved key after a refresh', async () => {
    const state = useSummary([{ provider: 'google', hasKey: false }])

    mocks.refresh.mockImplementation(async () => {
      state.data.value = { keys: [{ provider: 'google', hasKey: true }] }
    })

    const { hasKey, refresh } = useUserKeys()

    expect(hasKey('google')).toBe(false)

    await refresh()

    expect(hasKey('google')).toBe(true)
  })

  it('reflects a deleted key after a refresh', async () => {
    const state = useSummary([{ provider: 'google', hasKey: true }])

    mocks.refresh.mockImplementation(async () => {
      state.data.value = { keys: [{ provider: 'google', hasKey: false }] }
    })

    const { hasKey, refresh } = useUserKeys()

    expect(hasKey('google')).toBe(true)

    await refresh()

    expect(hasKey('google')).toBe(false)
  })

  it('keeps the last known keys when a background refresh fails', () => {
    const state = useSummary([{ provider: 'google', hasKey: false }])

    const {
      hasKey,
      hasKeyForProvider,
      hasAnyKey,
      keyStatusForProvider,
      pending,
    } = useUserKeys()

    expect(hasKey('google')).toBe(false)

    state.data.value = null
    state.error.value = new Error('offline')

    expect(hasKey('google')).toBe(false)
    expect(hasKeyForProvider('google')).toBe(false)
    expect(hasAnyKey.value).toBe(false)
    expect(keyStatusForProvider('google')).toBe('missing')
    expect(pending.value).toBe(false)
  })

  it('does not report pending while a background refresh is in flight '
    + 'once keys are already known', () => {
    const state = useSummary([{ provider: 'google', hasKey: true }])

    const { pending, hasKey } = useUserKeys()

    state.data.value = null
    state.pending.value = true

    expect(pending.value).toBe(false)
    expect(hasKey('google')).toBe(true)
  })

  it('reports a saved and a missing key status per provider and gateway', () => {
    useSummary([
      { provider: 'anthropic', hasKey: true },
      { provider: 'openai', hasKey: false },
      { provider: 'vercel-gateway', hasKey: true },
      { provider: 'cloudflare-gateway', hasKey: false },
    ])

    const { keyStatusForProvider } = useUserKeys()

    expect(keyStatusForProvider('anthropic')).toBe('saved')
    expect(keyStatusForProvider('openai')).toBe('missing')
    expect(keyStatusForProvider('vercel')).toBe('saved')
    expect(keyStatusForProvider('cloudflare')).toBe('missing')
  })

  it('reports unknown rather than saved while the summary is in flight', () => {
    useSummary(null, { pending: true })

    const { keyStatusForProvider } = useUserKeys()

    expect(keyStatusForProvider('anthropic')).toBe('unknown')
  })

  it('keeps the known status while a post-save refresh is in flight', () => {
    const state = useSummary([{ provider: 'anthropic', hasKey: true }])

    state.pending.value = true

    const { keyStatusForProvider } = useUserKeys()

    expect(keyStatusForProvider('anthropic')).toBe('saved')
  })

  it('reports unknown rather than saved when the summary request failed', () => {
    useSummary(null, { error: new Error('offline') })

    const { keyStatusForProvider } = useUserKeys()

    expect(keyStatusForProvider('anthropic')).toBe('unknown')
  })

  it('reports unknown for an id no provider metadata maps', () => {
    useSummary([{ provider: 'google', hasKey: true }])

    const { keyStatusForProvider } = useUserKeys()

    expect(keyStatusForProvider('not-a-provider')).toBe('unknown')
    expect(keyStatusForProvider('anthropic')).toBe('unknown')
  })

  it('reflects a refreshed summary in the key status', async () => {
    const state = useSummary([{ provider: 'google', hasKey: false }])

    mocks.refresh.mockImplementation(async () => {
      state.data.value = { keys: [{ provider: 'google', hasKey: true }] }
    })

    const { keyStatusForProvider, refresh } = useUserKeys()

    expect(keyStatusForProvider('google')).toBe('missing')

    await refresh()

    expect(keyStatusForProvider('google')).toBe('saved')
  })

  it('reports an account with no keys at all only when every entry is empty', () => {
    useSummary([
      { provider: 'google', hasKey: false },
      { provider: 'vercel-gateway', hasKey: false },
    ])

    expect(useUserKeys().hasAnyKey.value).toBe(false)

    useSummary([
      { provider: 'google', hasKey: false },
      { provider: 'vercel-gateway', hasKey: true },
    ])

    expect(useUserKeys().hasAnyKey.value).toBe(true)
  })

  it('asks for the keys of the space the user is in', () => {
    spaceId.value = '3'
    useSummary([])

    useUserKeys()
    usePersonalKeys()

    const requests = mocks.useLazyFetch.mock.calls.map((call) => {
      return [toValue(call[0]), toValue(call[1]?.key)]
    })

    expect(requests).toEqual([
      ['/api/v1/spaces/keys', 'space-keys:3'],
      ['/api/v1/profiles/keys', 'user-keys'],
    ])
  })

  it('never shows the keys of another space after a change', async () => {
    const state = useSummary([{ provider: 'openai', hasKey: false }])
    const { hasKey, savedKeyProviderIds } = useUserKeys()

    expect(hasKey('openai')).toBe(false)

    spaceId.value = '3'

    expect(savedKeyProviderIds.value).toBeNull()

    state.data.value = { keys: [{ provider: 'openai', hasKey: true }] }
    await nextTick()

    expect(savedKeyProviderIds.value).toEqual(['openai'])
  })

  it('knows which keys the organization pays for', () => {
    spaceId.value = '3'

    const state = useSummary([
      { provider: 'openai', hasKey: true, owner: 'organization' },
      { provider: 'anthropic', hasKey: true, owner: 'you' },
    ])
    const { isPaidByOrganization, isMemberKeyAllowed } = useUserKeys()

    expect(isPaidByOrganization('openai')).toBe(true)
    expect(isPaidByOrganization('anthropic')).toBe(false)
    expect(isPaidByOrganization('google')).toBe(false)
    expect(isMemberKeyAllowed.value).toBe(false)
    expect(state.data.value).not.toBeNull()
  })

  it('tells keys that are off from keys that are missing', () => {
    spaceId.value = '3'

    const state = useSummary([{ provider: 'openai', hasKey: false }])

    expect(useUserKeys().areModelKeysOff.value).toBe(false)

    state.data.value = { ...state.data.value, areModelKeysOff: true } as never

    const keys = useUserKeys()

    expect(keys.hasModelKey.value).toBe(false)
    expect(keys.areModelKeysOff.value).toBe(true)
  })

  it('does not count a search key as one that can answer', () => {
    useSummary([
      { provider: 'openai', hasKey: false },
      { provider: 'exa', hasKey: true },
    ])

    const { hasAnyKey, hasModelKey } = useUserKeys()

    expect(hasAnyKey.value).toBe(true)
    expect(hasModelKey.value).toBe(false)
  })

  it('forgets the lists of other spaces after a change of a key', async () => {
    const { payload } = useNuxtApp()

    payload.data['space-keys:3'] = { keys: [] }
    payload.data['organization-keys:acme'] = { keys: [] }
    payload.data['something-else'] = { kept: true }
    useSummary([])

    await usePersonalKeys().refresh()

    expect(mocks.refresh).toHaveBeenCalledOnce()
    expect(payload.data['space-keys:3']).toBeUndefined()
    expect(payload.data['organization-keys:acme']).toBeUndefined()
    expect(payload.data['something-else']).toEqual({ kept: true })
  })
})
