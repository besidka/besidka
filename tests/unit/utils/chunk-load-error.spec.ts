import { describe, expect, it, vi } from 'vitest'
import {
  CHUNK_RELOAD_GUARD_MS,
  NUXT_RELOAD_STORAGE_KEY,
  findBrokenBuildAssets,
  findUrlsInErrorMessage,
  isChunkLoadError,
  isChunkReloadSpent,
  recoverFromChunkLoadError,
  refreshBuildAssets,
} from '~/utils/chunk-load-error'

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))

  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
  }
}

describe('isChunkLoadError', () => {
  it('recognizes the stale chunk errors of every engine', () => {
    expect(isChunkLoadError(new TypeError('Importing a module script failed.')))
      .toBe(true)
    expect(isChunkLoadError(new TypeError(
      'Failed to fetch dynamically imported module: /_nuxt/Dw1.js',
    ))).toBe(true)
    expect(isChunkLoadError(new TypeError(
      'error loading dynamically imported module: /_nuxt/Dw1.js',
    ))).toBe(true)
    expect(isChunkLoadError(new Error('Unable to preload CSS for /a.css')))
      .toBe(true)
    expect(isChunkLoadError(Object.assign(new Error('x'), {
      name: 'ChunkLoadError',
    }))).toBe(true)
  })

  it('leaves other errors alone', () => {
    expect(isChunkLoadError(new Error('Load failed'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError({ message: 42 })).toBe(false)
  })
})

describe('isChunkReloadSpent', () => {
  function reloadRecord(path: string, expires: number) {
    return createStorage({
      [NUXT_RELOAD_STORAGE_KEY]: JSON.stringify({ path, expires }),
    })
  }

  it('is spent only for the same path inside the guard window', () => {
    expect(isChunkReloadSpent(createStorage(), '/chats/a', 1_000)).toBe(false)
    expect(isChunkReloadSpent(reloadRecord('/chats/a', 2_000), '/chats/a', 1_000))
      .toBe(true)
    expect(isChunkReloadSpent(reloadRecord('/chats/a', 2_000), '/chats/b', 1_000))
      .toBe(false)
    expect(isChunkReloadSpent(reloadRecord('/chats/a', 500), '/chats/a', 1_000))
      .toBe(false)
  })

  it('counts a storage it cannot read as spent', () => {
    expect(isChunkReloadSpent(undefined, '/chats/a')).toBe(true)
    expect(isChunkReloadSpent({
      getItem: () => {
        throw new Error('SecurityError')
      },
    }, '/chats/a')).toBe(true)
    expect(isChunkReloadSpent(
      createStorage({ [NUXT_RELOAD_STORAGE_KEY]: '{not json' }),
      '/chats/a',
    )).toBe(true)
  })
})

describe('recoverFromChunkLoadError', () => {
  it('reloads when the page has not reloaded for this path yet', () => {
    const reload = vi.fn()

    expect(recoverFromChunkLoadError({
      isReplyInProgress: false,
      hasUnsentDraft: false,
      storage: createStorage(),
      path: '/chats/a',
      reload,
    })).toBe('reloaded')
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('asks the user instead of reloading again', () => {
    const reload = vi.fn()
    const storage = createStorage({
      [NUXT_RELOAD_STORAGE_KEY]: JSON.stringify({
        path: '/chats/a',
        expires: 1_000 + CHUNK_RELOAD_GUARD_MS,
      }),
    })

    expect(recoverFromChunkLoadError({
      isReplyInProgress: false,
      hasUnsentDraft: false,
      storage,
      path: '/chats/a',
      reload,
      now: 1_000,
    })).toBe('blocked')
    expect(reload).not.toHaveBeenCalled()
  })

  it('never reloads over an unsent message', () => {
    const reload = vi.fn()

    expect(recoverFromChunkLoadError({
      isReplyInProgress: false,
      hasUnsentDraft: true,
      storage: createStorage(),
      path: '/chats/a',
      reload,
    })).toBe('blocked')
    expect(reload).not.toHaveBeenCalled()
  })

  it('waits for a streaming reply instead of cutting it off', () => {
    const reload = vi.fn()

    expect(recoverFromChunkLoadError({
      isReplyInProgress: true,
      hasUnsentDraft: false,
      storage: createStorage(),
      path: '/chats/a',
      reload,
    })).toBe('deferred')
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('findBrokenBuildAssets', () => {
  const origin = 'https://besidka.com'

  it('finds empty or failed build assets of this origin only', () => {
    const urls = findBrokenBuildAssets([
      { name: `${origin}/_nuxt/empty.js`, decodedBodySize: 0 },
      {
        name: `${origin}/_nuxt/missing.css`,
        decodedBodySize: 12,
        responseStatus: 404,
      },
      {
        name: `${origin}/_nuxt/fine.js`,
        decodedBodySize: 2048,
        responseStatus: 200,
      },
      { name: `${origin}/_nuxt/builds/latest.json`, decodedBodySize: 0 },
      { name: `${origin}/api/v1/chats`, decodedBodySize: 0 },
      { name: 'https://cdn.example.com/_nuxt/x.js', decodedBodySize: 0 },
      { name: 'not a url', decodedBodySize: 0 },
      { name: `${origin}/_nuxt/empty.js`, decodedBodySize: 0 },
    ], '/_nuxt/', origin)

    expect(urls).toEqual([
      `${origin}/_nuxt/empty.js`,
      `${origin}/_nuxt/missing.css`,
    ])
  })

  it('caps how many assets it refreshes', () => {
    const entries = Array.from({ length: 30 }, (_entry, index) => {
      return { name: `${origin}/_nuxt/${index}.js`, decodedBodySize: 0 }
    })

    expect(findBrokenBuildAssets(entries, '/_nuxt/', origin)).toHaveLength(20)
  })
})

describe('refreshBuildAssets', () => {
  it('fetches every url past the HTTP cache', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('ok'))

    await refreshBuildAssets(['/_nuxt/a.js', '/_nuxt/b.js'], fetcher)

    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(fetcher).toHaveBeenCalledWith('/_nuxt/a.js', expect.objectContaining({
      cache: 'reload',
      credentials: 'same-origin',
    }))
  })

  it('never throws when a fetch fails', async () => {
    const fetcher = vi.fn().mockImplementation(() => {
      throw new TypeError('Load failed')
    })

    await expect(
      refreshBuildAssets(['/_nuxt/a.js'], fetcher),
    ).resolves.toBeUndefined()
  })
})

describe('findUrlsInErrorMessage', () => {
  it('finds the chunk URL in a Chromium import error', () => {
    const error = new TypeError(
      'Failed to fetch dynamically imported module:'
      + ' https://besidka.com/_nuxt/Ab12.js',
    )

    expect(findUrlsInErrorMessage(error))
      .toEqual(['https://besidka.com/_nuxt/Ab12.js'])
  })

  it('finds nothing in the Safari message, which names no URL', () => {
    expect(findUrlsInErrorMessage(
      new TypeError('Importing a module script failed.'),
    )).toEqual([])
  })

  it('accepts a plain string and ignores values without a message', () => {
    expect(findUrlsInErrorMessage('Unable to preload https://a.test/x.css'))
      .toEqual(['https://a.test/x.css'])
    expect(findUrlsInErrorMessage(null)).toEqual([])
    expect(findUrlsInErrorMessage({ message: 42 })).toEqual([])
  })
})
