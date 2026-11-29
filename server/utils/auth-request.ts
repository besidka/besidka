import type { RequestEvent } from 'nuxt/server'
import { withPlatformScheme } from '~~/server/utils/auth-hosts'
import { readPlatformRequestUrl } from '~~/server/utils/request-public-origin'

export function resolveAuthRequest(event: RequestEvent): Request {
  return withPlatformScheme(event.req, readPlatformRequestUrl(event))
}
