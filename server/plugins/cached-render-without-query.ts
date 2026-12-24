import type { NitroRuntimeHooks } from 'nitropack/types'
import { isStaticPageCachePath } from '~~/config/static-page-cache'

type RenderBeforeContext = Parameters<NitroRuntimeHooks['render:before']>[0]

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('render:before', dropQueryFromCachedRender)
})

/**
 * One cached render answers every query string of its path
 * (`cache-key-without-query.ts`), so it must not see the query of the request
 * that happens to fill the cache. Nuxt writes the request URL into the page
 * payload, and the browser router prefers that URL over the address bar when
 * the two differ. With a bare path in the payload, the router keeps the
 * visitor's own query.
 *
 * The cached handler renders with its own event, so the incoming request, and
 * with it the logged path, keeps its query.
 */
export function dropQueryFromCachedRender(
  { event }: Pick<RenderBeforeContext, 'event'>,
): void {
  if (!event.context.cache) {
    return
  }

  const [pathname, query] = event.path.split('?')

  if (query === undefined || !isStaticPageCachePath(pathname)) {
    return
  }

  event._path = pathname
}
