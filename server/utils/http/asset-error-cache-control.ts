const IMMUTABLE_DIRECTIVE = /(?:^|,)\s*immutable\s*(?:,|$)/i

/**
 * Makes a failed static asset response uncacheable. Workers Static Assets
 * apply the `_headers` rules to a miss too, so a missing `/_nuxt/` file is
 * answered `404` with `cache-control: public, max-age=31536000, immutable`.
 * During a deploy an edge that still runs the previous version can answer
 * that 404 for a chunk of the new build, and the browser then keeps the 404
 * for a year: the chunk fails on every launch (BES-624). Any error response
 * that carries `immutable` gets `no-store` instead, so the next request goes
 * to the network.
 */
export function withUncacheableAssetError(response: Response): Response {
  if (response.status < 400) {
    return response
  }

  const cacheControl = response.headers.get('cache-control') || ''

  if (!IMMUTABLE_DIRECTIVE.test(cacheControl)) {
    return response
  }

  const headers = new Headers(response.headers)

  headers.set('cache-control', 'no-store')

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
