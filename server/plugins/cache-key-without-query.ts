import type { NitroRuntimeHooks } from 'nitropack/types'
import { isStaticPageCachePath } from '~~/config/static-page-cache'

type RequestHookEvent = Parameters<NitroRuntimeHooks['request']>[0]

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('request', dropQueryFromCacheKeyUrl)
})

export function dropQueryFromCacheKeyUrl(event: RequestHookEvent): void {
  const [pathname, query] = event.path.split('?')

  if (query === undefined || !isStaticPageCachePath(pathname)) {
    return
  }

  event.node.req.originalUrl = pathname
}
