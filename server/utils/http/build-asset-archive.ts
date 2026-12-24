import {
  BUILD_ASSET_KEY_PREFIX,
  isArchivedBuildAssetName,
} from '#shared/utils/build-asset-archive'

interface BuildAssetArchiveStorage {
  get: (
    key: string,
    type: 'stream',
  ) => Promise<ReadableStream | null>
}

const BUILD_ASSETS_PATH = '/_nuxt/'

const CONTENT_TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
}

/**
 * The archive name of a build asset request, or `undefined` when the archive
 * never holds it: another method, another path, or a file whose name does not
 * change with its content, such as `/_nuxt/builds/latest.json`.
 */
export function findArchivedBuildAssetName(
  request: Request,
): string | undefined {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return undefined
  }

  const { pathname } = new URL(request.url)

  if (!pathname.startsWith(BUILD_ASSETS_PATH)) {
    return undefined
  }

  const name = pathname.slice(BUILD_ASSETS_PATH.length)

  return isArchivedBuildAssetName(name) ? name : undefined
}

/**
 * Answers a missing `/_nuxt/` script or style from the archive that every
 * production deploy fills before it goes live. While a deploy spreads, a page
 * of one build can ask an edge that runs the other build for its chunks, and
 * Workers Static Assets only know the files of their own version, so the page
 * ended on the 500 screen (BES-606). The name holds a content hash, so the
 * archived copy is always the file the page asked for. Any failure keeps the
 * original 404. See docs/chunk-load-recovery.md.
 */
export async function withArchivedBuildAsset(
  request: Request,
  response: Response,
  storage: BuildAssetArchiveStorage | undefined,
): Promise<Response> {
  if (response.status !== 404 || !storage) {
    return response
  }

  const name = findArchivedBuildAssetName(request)

  if (!name) {
    return response
  }

  let body: ReadableStream | null

  try {
    body = await storage.get(`${BUILD_ASSET_KEY_PREFIX}${name}`, 'stream')
  } catch {
    return response
  }

  if (!body) {
    return response
  }

  if (request.method === 'HEAD') {
    await body.cancel()
  }

  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'cache-control': 'public, max-age=31536000, immutable',
      'content-type': CONTENT_TYPES[name.slice(name.lastIndexOf('.') + 1)]!,
      'x-content-type-options': 'nosniff',
      'x-build-asset-source': 'archive',
    },
  })
}
