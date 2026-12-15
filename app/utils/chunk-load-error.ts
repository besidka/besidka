export const NUXT_RELOAD_STORAGE_KEY = 'nuxt:reload'
export const CHUNK_RELOAD_GUARD_MS = 60_000
export const REPLY_IN_PROGRESS_STATE_KEY = 'chat-streaming'

const CHUNK_LOAD_ERROR_PATTERNS = [
  /importing a module script failed/i,
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /unable to preload css/i,
  /loading (?:css )?chunk \S+ failed/i,
]

type ReloadGuardStorage = Pick<Storage, 'getItem'>

export type ChunkLoadRecovery = 'reloaded' | 'deferred' | 'blocked'

/**
 * Whether an error is a failed lazy chunk: after a deploy the page still
 * asks for the previous build's chunk filenames, which no longer exist.
 * Safari words it "Importing a module script failed.", Chromium "Failed to
 * fetch dynamically imported module", Firefox "error loading dynamically
 * imported module".
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) {
    return false
  }

  const name = (error as { name?: unknown }).name
  const message = typeof error === 'string'
    ? error
    : (error as { message?: unknown }).message

  if (name === 'ChunkLoadError') {
    return true
  }

  if (typeof message !== 'string') {
    return false
  }

  return CHUNK_LOAD_ERROR_PATTERNS.some(pattern => pattern.test(message))
}

/**
 * Whether the page already reloaded itself for this path within the guard
 * window. Reads the record `reloadNuxtApp` keeps in `sessionStorage`
 * (`nuxt:reload`, `{ path, expires }`), so the guard adds no storage key of
 * its own. A storage that cannot be read counts as spent: without it
 * nothing could stop a reload loop.
 */
export function isChunkReloadSpent(
  storage: ReloadGuardStorage | undefined,
  path: string,
  now: number = Date.now(),
): boolean {
  if (!storage) {
    return true
  }

  try {
    const record = JSON.parse(
      storage.getItem(NUXT_RELOAD_STORAGE_KEY) || '{}',
    ) as { path?: unknown, expires?: unknown }

    return record.path === path
      && typeof record.expires === 'number'
      && record.expires > now
  } catch {
    return true
  }
}

/**
 * What to do about a stale chunk: reload once (`reloaded`; the caller's
 * `reload` must go through `reloadNuxtApp` with `CHUNK_RELOAD_GUARD_MS` as
 * its `ttl`, which records the guard), wait while a reply is still
 * streaming so the reload never cuts it off (`deferred`, the caller
 * reloads when the reply ends), or nothing when the composer holds an
 * unsent message (a reload could lose it) or the page already reloaded for
 * this path in the guard window (`blocked`, the caller asks the user to
 * reload).
 */
export function recoverFromChunkLoadError(input: {
  isReplyInProgress: boolean
  hasUnsentDraft: boolean
  storage: ReloadGuardStorage | undefined
  path: string
  reload: () => void
  now?: number
}): ChunkLoadRecovery {
  if (input.isReplyInProgress) {
    return 'deferred'
  }

  if (
    input.hasUnsentDraft
    || isChunkReloadSpent(input.storage, input.path, input.now)
  ) {
    return 'blocked'
  }

  input.reload()

  return 'reloaded'
}

const BUILD_ASSET_FILE = /\.(?:m?js|css)$/
const MAX_BUILD_ASSET_REFRESHES = 20
const BUILD_ASSET_REFRESH_TIMEOUT_MS = 5_000

export interface BuildAssetTiming {
  name: string
  decodedBodySize: number
  responseStatus?: number
}

/**
 * The build assets this page loaded that came back broken: an HTTP error
 * (where the browser reports `responseStatus`) or an empty body. A missing
 * `/_nuxt/` file is an empty `404`, and before BES-624 it was cached for a
 * year, so a chunk that failed once during a deploy failed on every launch.
 * Safari reports no status, so the empty body is the sign there.
 */
export function findBrokenBuildAssets(
  entries: readonly BuildAssetTiming[],
  buildAssetsPath: string,
  origin: string,
): string[] {
  const urls = new Set<string>()

  for (const entry of entries) {
    let url: URL

    try {
      url = new URL(entry.name)
    } catch {
      continue
    }

    if (
      url.origin !== origin
      || !url.pathname.startsWith(buildAssetsPath)
      || !BUILD_ASSET_FILE.test(url.pathname)
    ) {
      continue
    }

    const hasErrorStatus = typeof entry.responseStatus === 'number'
      && entry.responseStatus >= 400

    if (!hasErrorStatus && entry.decodedBodySize > 0) {
      continue
    }

    urls.add(url.href)
  }

  return [...urls].slice(0, MAX_BUILD_ASSET_REFRESHES)
}

const ERROR_MESSAGE_URL = /https?:\/\/[^\s'"<>()]+/g

/**
 * The URLs named in a chunk error message, such as Chromium's "Failed to
 * fetch dynamically imported module: <url>". They cover a chunk whose
 * resource timing entry is gone because the buffer filled up in a long
 * session. Safari names no URL, so this returns nothing there.
 */
export function findUrlsInErrorMessage(error: unknown): string[] {
  const message = typeof error === 'string'
    ? error
    : (error as { message?: unknown } | null | undefined)?.message

  if (typeof message !== 'string') {
    return []
  }

  return message.match(ERROR_MESSAGE_URL) ?? []
}

/**
 * Fetches each URL past the HTTP cache (`cache: 'reload'`), which replaces
 * a cached broken response with the current file, so the next page load
 * gets the chunk instead of the cached error. Never throws.
 */
export async function refreshBuildAssets(
  urls: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!urls.length) {
    return
  }

  await Promise.allSettled(urls.map(async (url) => {
    return fetcher(url, {
      cache: 'reload',
      credentials: 'same-origin',
      signal: AbortSignal.timeout(BUILD_ASSET_REFRESH_TIMEOUT_MS),
    })
  }))
}
