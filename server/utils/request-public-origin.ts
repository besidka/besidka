import type { RequestEvent } from 'nuxt/server'
import { getRequestURL } from 'nuxt/server'
import { resolvePublicOrigin } from '~~/server/utils/auth-hosts'

/**
 * The URL the Worker itself was called with, which keeps the real scheme and
 * host. Undefined outside Workers, such as in `nuxt dev`.
 */
export function readPlatformRequestUrl(event: RequestEvent): URL | undefined {
  const platform = event.context?.cloudflare as { url?: unknown } | undefined
  const platformUrl = platform?.url

  return platformUrl instanceof URL ? platformUrl : undefined
}

function resolvePlatformRequestUrl(event: RequestEvent): URL {
  return readPlatformRequestUrl(event) ?? getRequestURL(event)
}

/**
 * The origin the client called, with the scheme the Worker received. Use it
 * instead of `getRequestURL(event).origin`, which reports http on Workers.
 */
export function resolveRequestOrigin(event: RequestEvent): string {
  return resolvePlatformRequestUrl(event).origin
}

export function resolveRequestPublicOrigin(event: RequestEvent): string {
  const config = useRuntimeConfig()

  return resolvePublicOrigin(
    resolvePlatformRequestUrl(event),
    String(config.public.baseUrl ?? ''),
    String(config.authAdditionalAllowedHosts ?? ''),
  )
}
