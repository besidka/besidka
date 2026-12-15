import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import plugin from '../../../app/plugins/02.chunk-error.client'
import {
  CHUNK_RELOAD_GUARD_MS,
  NUXT_RELOAD_STORAGE_KEY,
} from '~/utils/chunk-load-error'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  resourceEntries: [] as Array<{
    name: string
    decodedBodySize: number
    responseStatus?: number
  }>,
  draft: null as string | null,
  reloadNuxtApp: vi.fn(),
  useInfoMessage: vi.fn(),
}))

mockNuxtImport('reloadNuxtApp', () => mocks.reloadNuxtApp)
mockNuxtImport('useInfoMessage', () => mocks.useInfoMessage)
mockNuxtImport('usePreferenceStorage', () => {
  return () => ({ getItem: () => mocks.draft })
})

type ChunkErrorHook = (payload: { error: unknown }) => void

const STALE_CHUNK_ERROR = new TypeError(
  'Failed to fetch dynamically imported module: /_nuxt/old.js',
)

function install() {
  const hooks: ChunkErrorHook[] = []
  const result = plugin({
    runWithContext: (fn: () => unknown) => fn(),
    hook: (name: string, handler: ChunkErrorHook) => {
      if (name === 'app:chunkError') {
        hooks.push(handler)
      }
    },
  } as never) as unknown as {
    provide: { recoverFromChunkError: () => void }
  }

  return {
    emitChunkError: (error: unknown = STALE_CHUNK_ERROR) => {
      hooks.forEach(hook => hook({ error }))
    },
    recover: result.provide.recoverFromChunkError,
  }
}

describe('chunk-error-recovery plugin', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mocks.fetch)
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue(new Response('ok'))
    mocks.resourceEntries = []
    vi.spyOn(performance, 'getEntriesByType').mockImplementation(() => {
      return mocks.resourceEntries as unknown as PerformanceEntryList
    })
    mocks.draft = null
    mocks.reloadNuxtApp.mockReset()
    mocks.useInfoMessage.mockReset()
    window.sessionStorage.clear()
    useState<boolean>('chat-streaming').value = false
  })

  afterEach(() => {
    window.sessionStorage.clear()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reloads once for a stale chunk and shows no error toast', async () => {
    const { emitChunkError, recover } = install()

    emitChunkError()
    recover()

    await vi.waitFor(() => {
      expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    })
    expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    expect(mocks.reloadNuxtApp).toHaveBeenCalledWith({
      path: window.location.pathname + window.location.search,
      ttl: CHUNK_RELOAD_GUARD_MS,
    })
    expect(mocks.useInfoMessage).not.toHaveBeenCalled()
  })

  it('asks for a manual reload instead of looping', () => {
    window.sessionStorage.setItem(NUXT_RELOAD_STORAGE_KEY, JSON.stringify({
      path: window.location.pathname + window.location.search,
      expires: Date.now() + CHUNK_RELOAD_GUARD_MS,
    }))

    const { emitChunkError } = install()

    emitChunkError()
    emitChunkError()

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
    expect(mocks.useInfoMessage).toHaveBeenCalledTimes(1)
    expect(mocks.useInfoMessage).toHaveBeenCalledWith(
      'Besidka was updated. Reload the page to continue.',
    )
  })

  it('waits for a streaming reply to end before reloading', async () => {
    const isStreaming = useState<boolean>('chat-streaming')

    isStreaming.value = true

    const { emitChunkError } = install()

    emitChunkError()

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
    expect(mocks.useInfoMessage).toHaveBeenCalledWith(
      'Besidka was updated. The page reloads when this reply finishes.',
    )

    isStreaming.value = false
    await nextTick()

    await vi.waitFor(() => {
      expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    })
  })

  it('fetches a cached broken chunk past the cache before reloading', async () => {
    const origin = window.location.origin

    mocks.resourceEntries = [
      { name: `${origin}/_nuxt/broken.js`, decodedBodySize: 0 },
      { name: `${origin}/_nuxt/fine.js`, decodedBodySize: 2048 },
    ]

    let releaseFetch: () => void = () => {}

    mocks.fetch.mockImplementation(() => {
      return new Promise<Response>((resolve) => {
        releaseFetch = () => resolve(new Response('ok'))
      })
    })

    const { emitChunkError } = install()

    emitChunkError()
    await nextTick()

    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(mocks.fetch).toHaveBeenCalledWith(
      `${origin}/_nuxt/broken.js`,
      expect.objectContaining({ cache: 'reload' }),
    )
    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()

    releaseFetch()

    await vi.waitFor(() => {
      expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    })
  })

  it('still reloads when refreshing a broken chunk fails', async () => {
    mocks.resourceEntries = [{
      name: `${window.location.origin}/_nuxt/broken.js`,
      decodedBodySize: 0,
    }]
    mocks.fetch.mockRejectedValue(new TypeError('Load failed'))

    const { emitChunkError } = install()

    emitChunkError()

    await vi.waitFor(() => {
      expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    })
  })

  it('refreshes a broken chunk so a manual reload works', async () => {
    window.sessionStorage.setItem(NUXT_RELOAD_STORAGE_KEY, JSON.stringify({
      path: window.location.pathname + window.location.search,
      expires: Date.now() + CHUNK_RELOAD_GUARD_MS,
    }))
    mocks.resourceEntries = [{
      name: `${window.location.origin}/_nuxt/broken.js`,
      decodedBodySize: 0,
      responseStatus: 404,
    }]

    const { emitChunkError } = install()

    emitChunkError()

    await vi.waitFor(() => {
      expect(mocks.fetch).toHaveBeenCalledTimes(1)
    })
    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
    expect(mocks.useInfoMessage).toHaveBeenCalledWith(
      'Besidka was updated. Reload the page to continue.',
    )
  })

  it('refreshes broken chunks only once per page', async () => {
    window.sessionStorage.setItem(NUXT_RELOAD_STORAGE_KEY, JSON.stringify({
      path: window.location.pathname + window.location.search,
      expires: Date.now() + CHUNK_RELOAD_GUARD_MS,
    }))
    mocks.resourceEntries = [{
      name: `${window.location.origin}/_nuxt/broken.js`,
      decodedBodySize: 0,
      responseStatus: 404,
    }]

    const { emitChunkError } = install()

    emitChunkError()
    emitChunkError()
    emitChunkError()

    await vi.waitFor(() => {
      expect(mocks.fetch).toHaveBeenCalledTimes(1)
    })
    expect(mocks.useInfoMessage).toHaveBeenCalledTimes(1)
  })

  it('refreshes the chunk the error names when timing has no entry', async () => {
    const url = `${window.location.origin}/_nuxt/late.js`

    const { emitChunkError } = install()

    emitChunkError(new TypeError(
      `Failed to fetch dynamically imported module: ${url}`,
    ))

    await vi.waitFor(() => {
      expect(mocks.reloadNuxtApp).toHaveBeenCalledTimes(1)
    })
    expect(mocks.fetch).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ cache: 'reload' }),
    )
  })

  it('ignores a failed async data fetch reported as a chunk error', () => {
    const { emitChunkError } = install()
    const fetchError = Object.assign(
      new Error(
        '[GET] "/api/v1/shared/test/context": 404 Page not found',
      ),
      { name: 'FetchError', statusCode: 404 },
    )

    emitChunkError(fetchError)

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
    expect(mocks.useInfoMessage).not.toHaveBeenCalled()
  })

  it('keeps an unsent message instead of reloading over it', () => {
    mocks.draft = 'Half-written question'

    const { emitChunkError } = install()

    emitChunkError()

    expect(mocks.reloadNuxtApp).not.toHaveBeenCalled()
    expect(mocks.useInfoMessage).toHaveBeenCalledWith(
      'Besidka was updated. Reload the page to continue.',
    )
  })
})
