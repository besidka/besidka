export function isSecureBaseUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).protocol === 'https:'
  } catch (exception) {
    void exception

    return false
  }
}

export function parseAdditionalHosts(additionalHosts: string): string[] {
  const hosts = additionalHosts
    .split(',')
    .map(host => host.trim())
    .filter(Boolean)

  return [...new Set(hosts)]
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Matches a bare hostname (no port) against a pattern where `*` stands for
 * one or more characters inside a single DNS label, so `*-besidka.example.dev`
 * accepts `pr-442-besidka.example.dev` but never a host spanning extra labels.
 */
export function matchesHostnamePattern(
  hostname: string,
  pattern: string,
): boolean {
  const normalizedHostname = hostname.toLowerCase()
  const normalizedPattern = pattern.toLowerCase()

  if (!normalizedPattern.includes('*')) {
    return normalizedHostname === normalizedPattern
  }

  const expression = normalizedPattern
    .split('*')
    .map(escapeRegularExpression)
    .join('[^.]+')

  return new RegExp(`^${expression}$`).test(normalizedHostname)
}

function getBaseAllowedHosts(baseUrl: string): string[] {
  if (!baseUrl) {
    return []
  }

  const url = new URL(baseUrl)
  const host = url.host
  const hostname = url.hostname

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return [host, 'localhost:*', '127.0.0.1:*']
  }

  const parts = hostname.split('.')
  const twoPartDomain = parts.slice(-2).join('.')

  if (hostname === twoPartDomain) {
    return [host, `www.${hostname}`]
  }

  if (hostname === `www.${twoPartDomain}`) {
    return [host, twoPartDomain]
  }

  const subdomain = parts[0]
  const rest = parts.slice(1).join('.')

  return [host, `*-${subdomain}.${rest}`]
}

export function getAllowedHosts(
  baseUrl: string,
  additionalHosts: string = '',
): string[] {
  const baseHosts = getBaseAllowedHosts(baseUrl)

  if (!baseHosts.length) {
    return baseHosts
  }

  return [
    ...new Set([...baseHosts, ...parseAdditionalHosts(additionalHosts)]),
  ]
}

/**
 * WebAuthn requires the relying-party ID to equal the origin's effective
 * domain, or be a registrable-domain suffix of it that is not itself a
 * public suffix (browsers reject a bare public suffix as an RP ID, since it
 * would let unrelated tenants of a shared domain share a WebAuthn scope).
 * Stripping only a leading `www.` satisfies both constraints for every host
 * this app serves: apex and `www` intentionally share credentials in
 * production, while every other host — including multi-label public
 * suffixes such as `*.workers.dev` — keeps its full hostname, which trivially
 * equals the effective domain and can never be a bare public suffix.
 */
export function getRelyingPartyId(baseUrl: string): string {
  if (!baseUrl) {
    return 'localhost'
  }

  const hostname = new URL(baseUrl).hostname

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return 'localhost'
  }

  if (hostname.startsWith('www.')) {
    return hostname.slice('www.'.length)
  }

  return hostname
}

/**
 * The origin to put in links the app hands out. A request on one of the
 * additional allowed hosts (the per-PR Cloudflare Previews) gets its own
 * origin, because the configured base URL there is the long-lived preview,
 * which runs `main` and may lack the linked route. Every other request,
 * including all of production, gets the configured base URL.
 */
export function resolvePublicOrigin(
  requestUrl: URL,
  baseUrl: string,
  additionalHosts: string = '',
): string {
  const configuredOrigin = baseUrl.replace(/\/$/, '')

  if (requestUrl.protocol !== 'https:') {
    return configuredOrigin
  }

  const isAdditionalHost = parseAdditionalHosts(additionalHosts)
    .some((pattern) => {
      return matchesHostnamePattern(requestUrl.hostname, pattern)
    })

  return isAdditionalHost ? requestUrl.origin : configuredOrigin
}

/**
 * Returns the request with the scheme the platform received it on. On
 * Workers, Nitro rebuilds the request from its h3 v1 node shim and reports
 * every URL as http, while the Worker itself was called on https. Better Auth
 * derives OAuth redirect URIs and the OAuth proxy decision from this URL, so
 * a wrong scheme breaks every social sign-in. Only the scheme of the same
 * host is corrected; anything else returns the request unchanged.
 */
export function withPlatformScheme(
  request: Request,
  platformUrl: URL | undefined,
): Request {
  if (!platformUrl) {
    return request
  }

  const requestUrl = new URL(request.url)

  if (
    requestUrl.host !== platformUrl.host
    || requestUrl.protocol === platformUrl.protocol
  ) {
    return request
  }

  requestUrl.protocol = platformUrl.protocol

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
  }

  if (request.body) {
    init.body = request.body
    init.duplex = 'half'
  }

  return new Request(requestUrl, init)
}
